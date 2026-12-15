(() => {
  "use strict";

  const PACKET_SRCS = {
    takari: "assets/food/packet-takari.png",
    hokky: "assets/food/packet-hokky.png",
    xing: "assets/food/packet-xing.png",
  };

  const MAX_CLICKS_PER_PACKET = 5;
  const STREAK_WINDOW_MS = 35000;
  const COOLDOWN_MS = 14000;

  const stage = document.getElementById("pond-stage");
  const pondCanvas = document.getElementById("pond-canvas");
  const toastEl = document.getElementById("feeding-toast");
  const packets = Array.from(document.querySelectorAll(".food-packet"));
  if (!stage || !pondCanvas || !toastEl || packets.length === 0) return;

  // Independent per-packet feeding limiter
  const packetState = {
    takari: { drops: [], cooldownUntil: 0, timer: null },
    hokky: { drops: [], cooldownUntil: 0, timer: null },
    xing: { drops: [], cooldownUntil: 0, timer: null },
  };

  let toastTimer = null;
  let pourResetTimer = null;
  let selectedFood = null; // Currently attached packet key
  let cursorEl = null;
  let lastPointer = { x: -999, y: -999 };
  let isPouring = false;

  function pondApi() {
    return window.__KOI_POND__ || null;
  }

  function showOverfeedPopup() {
    toastEl.hidden = false;
    requestAnimationFrame(() => {
      toastEl.classList.add("is-visible");
    });
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.classList.remove("is-visible");
      setTimeout(() => {
        if (!toastEl.classList.contains("is-visible")) {
          toastEl.hidden = true;
        }
      }, 280);
    }, 5200);
  }

  function syncTrayClasses() {
    const now = Date.now();
    for (const btn of packets) {
      const food = btn.dataset.food;
      const st = packetState[food];
      const inCooldown = Boolean(st && now < st.cooldownUntil);
      btn.classList.toggle("is-cooldown", inCooldown);
      btn.classList.toggle("is-selected", selectedFood === food && !inCooldown);
    }
  }

  function updateCursorEl(x, y) {
    if (!cursorEl) return;
    lastPointer.x = x;
    lastPointer.y = y;
    const api = pondApi();
    const overPond = Boolean(api && api.isPointOverPond(x, y));
    const angle = isPouring ? -44 : overPond ? -22 : -8;
    const scale = isPouring ? 1.08 : 1.0;
    // Offset slightly so the bottom-left spout of the tilted packet aligns cleanly with the click point
    cursorEl.style.transform = `translate3d(${Math.round(x - 16)}px, ${Math.round(y - 46)}px, 0) rotate(${angle}deg) scale(${scale})`;
  }

  function attachPacketToCursor(foodKey, clientX, clientY) {
    const st = packetState[foodKey];
    if (st && Date.now() < st.cooldownUntil) {
      showOverfeedPopup();
      return;
    }

    if (selectedFood === foodKey) {
      detachPacket();
      return;
    }

    if (cursorEl) {
      cursorEl.remove();
      cursorEl = null;
    }

    selectedFood = foodKey;
    stage.classList.add("is-carrying-food");
    const api = pondApi();
    if (api) api.setCarryingFood(true);

    const el = document.createElement("div");
    el.className = "cursor-packet";
    const img = document.createElement("img");
    img.src = PACKET_SRCS[foodKey] || PACKET_SRCS.takari;
    img.alt = "";
    img.draggable = false;
    el.appendChild(img);
    document.body.appendChild(el);
    cursorEl = el;

    syncTrayClasses();
    updateCursorEl(clientX, clientY);
  }

  function detachPacket() {
    selectedFood = null;
    isPouring = false;
    stage.classList.remove("is-carrying-food");
    if (cursorEl) {
      cursorEl.remove();
      cursorEl = null;
    }
    const api = pondApi();
    if (api) api.setCarryingFood(false);
    syncTrayClasses();
  }

  function enterPacketCooldown(foodKey) {
    const st = packetState[foodKey];
    if (!st) return;
    st.cooldownUntil = Date.now() + COOLDOWN_MS;
    if (selectedFood === foodKey) {
      detachPacket();
    } else {
      syncTrayClasses();
    }
    showOverfeedPopup();

    if (st.timer) clearTimeout(st.timer);
    st.timer = setTimeout(() => {
      st.cooldownUntil = 0;
      st.drops = [];
      syncTrayClasses();
    }, COOLDOWN_MS);
  }

  function tryDispenseFromSelected(clientX, clientY) {
    if (!selectedFood) return;
    const foodKey = selectedFood;
    const st = packetState[foodKey];
    const now = Date.now();

    if (now < st.cooldownUntil) {
      showOverfeedPopup();
      detachPacket();
      return;
    }

    const api = pondApi();
    if (!api || !api.isPointOverPond(clientX, clientY)) {
      return;
    }

    st.drops = st.drops.filter((ts) => now - ts < STREAK_WINDOW_MS);
    if (
      st.drops.length > 0 &&
      now - st.drops[st.drops.length - 1] > 12000 &&
      api.getPelletCount() === 0
    ) {
      st.drops = [];
    }

    if (st.drops.length >= MAX_CLICKS_PER_PACKET) {
      enterPacketCooldown(foodKey);
      return;
    }

    const dropped = api.dropFood(clientX, clientY, foodKey);
    if (dropped) {
      st.drops.push(now);
      // Brief pour tilt while keeping packet attached to cursor for repeated clicks
      isPouring = true;
      updateCursorEl(clientX, clientY);
      if (pourResetTimer) clearTimeout(pourResetTimer);
      pourResetTimer = setTimeout(() => {
        isPouring = false;
        if (cursorEl) updateCursorEl(lastPointer.x, lastPointer.y);
      }, 210);
    }
  }

  // Click any packet in either bottom corner to attach/switch/detach
  for (const btn of packets) {
    btn.addEventListener("pointerdown", (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      attachPacketToCursor(btn.dataset.food, e.clientX, e.clientY);
    });
  }

  // Keep attached packet smoothly following cursor across the viewport
  window.addEventListener("pointermove", (e) => {
    if (!selectedFood || !cursorEl) return;
    updateCursorEl(e.clientX, e.clientY);
  });

  // Click anywhere inside the pond to pour pellets from the cursor packet while keeping it attached
  pondCanvas.addEventListener("pointerdown", (e) => {
    if (!selectedFood) return;
    if (e.button !== undefined && e.button !== 0) {
      if (e.button === 2) detachPacket();
      return;
    }
    updateCursorEl(e.clientX, e.clientY);
    tryDispenseFromSelected(e.clientX, e.clientY);
  });

  // Right-click or Escape cleanly puts the attached packet back
  window.addEventListener("contextmenu", (e) => {
    if (selectedFood) {
      e.preventDefault();
      detachPacket();
    }
  });

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && selectedFood) {
      detachPacket();
    }
  });
})();
