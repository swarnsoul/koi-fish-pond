(() => {
  "use strict";

  const BASE_POND_W = 640;
  const BASE_POND_H = 500;
  const MOBILE_BG_W = 309;
  const MOBILE_BG_H = 500;
  const SCENE_SCALE = 2;
  const SIM_SCALE = 2;

  const DAMPING = 0.974;
  const FIXED_STEP = 1 / 60;

  // Koi grid mesh resolution for curved spine + flowing pectoral/tail fins
  const MESH_COLS = 36;
  const MESH_ROWS = 18;
  const KOI_SIZE_MULT = 1.18;

  // Solid rock centers & radii in 640x500 desktop pond-background space
  const BASE_OBSTACLES = [
    { x: 158, y: 60, r: 48 },   // top-left rock
    { x: 592, y: 202, r: 42 },  // right-middle rock
    { x: 168, y: 409, r: 58 },  // bottom-left rock
  ];

  // Solid rock centers & radii in 309x500 mobile pond-background-mobile space
  const MOBILE_OBSTACLES = [
    { x: 57, y: 60, r: 36 },    // top-left rock
    { x: 278, y: 165, r: 32 },  // right-middle rock
    { x: 93, y: 425, r: 44 },   // bottom-left rock
  ];

  // Logical 1x dimensions (textures are 3x resolution for razor-sharp rendering)
  const KOI_SPECS = [
    {
      name: "koi-1",
      src: "assets/koi-1.png",
      baseW: 134,
      baseH: 63,
      pivotX: 82,
      pivotY: 31,
      baseSpeed: 17,
      swimRate: 0.29,
      waveNumber: 5.4,
      tailAmp: 18.0,
      startX: 165,
      startY: 145,
      startAngle: 0.38,
      initTargetX: 465,
      initTargetY: 345,
      seed: 11.3,
    },
    {
      name: "koi-2",
      src: "assets/koi-2.png",
      baseW: 116,
      baseH: 58,
      pivotX: 71,
      pivotY: 28,
      baseSpeed: 20,
      swimRate: 0.30,
      waveNumber: 5.6,
      tailAmp: 17.0,
      startX: 475,
      startY: 155,
      startAngle: -0.25,
      initTargetX: 655,
      initTargetY: 115,
      seed: 47.9,
    },
    {
      name: "koi-3",
      src: "assets/koi-3.png",
      baseW: 123,
      baseH: 58,
      pivotX: 75,
      pivotY: 28,
      baseSpeed: 14,
      swimRate: 0.27,
      waveNumber: 5.3,
      tailAmp: 17.5,
      startX: 325,
      startY: 395,
      startAngle: -1.65,
      initTargetX: 255,
      initTargetY: 125,
      seed: 89.1,
    },
    {
      name: "koi-4",
      src: "assets/koi-4.png",
      baseW: 138,
      baseH: 64,
      pivotX: 94,
      pivotY: 32,
      baseSpeed: 18,
      swimRate: 0.28,
      waveNumber: 5.5,
      tailAmp: 18.5,
      startX: 465,
      startY: 370,
      startAngle: 0.45,
      initTargetX: 645,
      initTargetY: 445,
      seed: 131.7,
    },
    {
      name: "koi-5",
      src: "assets/koi-5.png",
      baseW: 136,
      baseH: 58,
      pivotX: 92,
      pivotY: 29,
      baseSpeed: 16,
      swimRate: 0.29,
      waveNumber: 5.4,
      tailAmp: 17.5,
      startX: 195,
      startY: 310,
      startAngle: -0.45,
      initTargetX: 460,
      initTargetY: 185,
      seed: 173.4,
    },
    {
      name: "koi-6",
      src: "assets/koi-6.png",
      baseW: 134,
      baseH: 60,
      pivotX: 96,
      pivotY: 30,
      baseSpeed: 13,
      swimRate: 0.26,
      waveNumber: 5.1,
      tailAmp: 16.5,
      startX: 330,
      startY: 120,
      startAngle: -1.45,
      initTargetX: 345,
      initTargetY: -22,
      seed: 219.8,
    },
  ];

  const canvas = document.getElementById("pond-canvas");
  const stage = document.getElementById("pond-stage");

  const gl = canvas.getContext("webgl2", {
    alpha: true,
    antialias: true,
    premultipliedAlpha: true,
    powerPreference: "high-performance",
  });
  if (!gl) {
    throw new Error("WebGL2 is required for the koi pond shader pipeline.");
  }

  // Dynamic logical pond & simulation dimensions (640x500 on desktop; full-screen aspect on mobile)
  let pondW = BASE_POND_W;
  let pondH = BASE_POND_H;
  let simW = pondW / SIM_SCALE;
  let simH = pondH / SIM_SCALE;
  let isFullScreenMobile = false;

  // Full-viewport world coordinate space (desktop frames pond inside lush animated garden)
  let viewW = BASE_POND_W;
  let viewH = BASE_POND_H;
  let pondOffX = 0;
  let pondOffY = 0;
  let pointerWorld = { x: -9999, y: -9999 };
  let pointerActive = false;
  let garden = null;

  // Placement of pond-background.png inside logical (pondW, pondH) space
  let bgRect = { x: 0, y: 0, w: BASE_POND_W, h: BASE_POND_H };
  let rotateBg90 = false;
  let activeObstacles = BASE_OBSTACLES.slice();

  let prevH = new Float32Array(simW * simH);
  let currH = new Float32Array(simW * simH);
  let waterMask = new Uint8Array(simW * simH);
  let rippleTexBytes = new Uint8Array(simW * simH * 4);
  let baseMaskAlpha = null; // 640x500 alpha array from pond-background.png

  const clickRings = [];
  const pellets = [];
  const activePointers = new Map();
  const ringData = new Float32Array(24);
  let carryingFood = false;

  const FOOD_PALETTES = {
    takari: [
      [0.82, 0.36, 0.16],
      [0.37, 0.56, 0.18],
      [0.88, 0.30, 0.17],
      [0.72, 0.48, 0.20],
    ],
    hokky: [
      [0.54, 0.32, 0.14],
      [0.44, 0.24, 0.10],
      [0.64, 0.39, 0.18],
    ],
    xing: [
      [0.76, 0.52, 0.22],
      [0.64, 0.40, 0.16],
      [0.83, 0.59, 0.26],
    ],
  };

  let kois = [];
  let ambientTimer = 0.4;
  let simTime = 0;
  let lastTime = 0;
  let accumulator = 0;
  let rippleDirty = true;
  let glInitialized = false;
  let ready = false;

  // WebGL resources & cached uniform locations
  let quadVAO = null;
  let bgProgram = null;
  let koiProgram = null;
  let blurProgram = null;
  let waterProgram = null;
  let pelletProgram = null;
  let lotusProgram = null;

  let bgU = null;
  let koiU = null;
  let blurU = null;
  let waterU = null;
  let pelletU = null;
  let lotusU = null;

  // Floating lotus flowers & lily pads anchored calmly in outer pond pockets
  const LOTUS_SPECS = [
    // Upper-right cove: 3 varied lily pads + 1 full-bloom pink-cream lotus flower
    {
      id: "pad-ur-1",
      src: "assets/garden/lotus-pad-1.png",
      kind: "pad",
      desk: { u: 0.805, v: 0.225, size: 76, angle: -0.35 },
      mob: { u: 0.815, v: 0.148, size: 62, angle: -0.35 },
      drift: [2.4, 1.8],
      rotAmp: 0.048,
      seed: 1.4,
    },
    {
      id: "pad-ur-2",
      src: "assets/garden/lotus-pad-3.png",
      kind: "pad",
      desk: { u: 0.862, v: 0.165, size: 54, angle: 1.15 },
      mob: { u: 0.875, v: 0.108, size: 44, angle: 1.15 },
      drift: [2.0, 1.5],
      rotAmp: 0.055,
      seed: 3.1,
    },
    {
      id: "pad-ur-3",
      src: "assets/garden/lotus-pad-2.png",
      kind: "pad",
      desk: { u: 0.842, v: 0.278, size: 62, angle: -1.75 },
      mob: { u: 0.852, v: 0.194, size: 50, angle: -1.75 },
      drift: [2.2, 1.7],
      rotAmp: 0.044,
      seed: 5.2,
    },
    {
      id: "flower-ur-1",
      src: "assets/garden/lotus-flower-1.png",
      kind: "flower",
      desk: { u: 0.822, v: 0.212, size: 52, angle: 0.24 },
      mob: { u: 0.832, v: 0.138, size: 44, angle: 0.24 },
      drift: [2.1, 1.6],
      rotAmp: 0.036,
      seed: 2.3,
    },
    // Mid-left quiet pocket: 2 lily pads + 1 cupped blush-rose lotus flower
    {
      id: "pad-ml-1",
      src: "assets/garden/lotus-pad-2.png",
      kind: "pad",
      desk: { u: 0.155, v: 0.495, size: 70, angle: 0.62 },
      mob: { u: 0.155, v: 0.455, size: 56, angle: 0.62 },
      drift: [2.3, 1.9],
      rotAmp: 0.050,
      seed: 7.6,
    },
    {
      id: "pad-ml-2",
      src: "assets/garden/lotus-pad-3.png",
      kind: "pad",
      desk: { u: 0.128, v: 0.578, size: 48, angle: -2.15 },
      mob: { u: 0.125, v: 0.515, size: 40, angle: -2.15 },
      drift: [1.9, 1.4],
      rotAmp: 0.058,
      seed: 9.4,
    },
    {
      id: "flower-ml-2",
      src: "assets/garden/lotus-flower-2.png",
      kind: "flower",
      desk: { u: 0.162, v: 0.502, size: 44, angle: -0.32 },
      mob: { u: 0.162, v: 0.460, size: 37, angle: -0.32 },
      drift: [2.0, 1.6],
      rotAmp: 0.038,
      seed: 8.5,
    },
    // Lower-right margin: single calm floating lily pad
    {
      id: "pad-lr-1",
      src: "assets/garden/lotus-pad-1.png",
      kind: "pad",
      desk: { u: 0.818, v: 0.805, size: 58, angle: 2.05 },
      mob: { u: 0.845, v: 0.715, size: 48, angle: 2.05 },
      drift: [2.1, 1.7],
      rotAmp: 0.046,
      seed: 12.1,
    },
  ];
  let lotusItems = [];

  let bgTex = null;
  let bgMobileTex = null;
  let rippleTex = null;
  let sceneFBO = null;
  let shadowFBO = null;
  let blurFBO = null;

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function smoothstep(e0, e1, x) {
    const t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function wrapAngle(a) {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }

  function hash1(n) {
    const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
    return (s - Math.floor(s)) * 2 - 1;
  }

  function noise1D(x) {
    const i = Math.floor(x);
    const f = x - i;
    const u = f * f * f * (f * (f * 6 - 15) + 10);
    const g0 = hash1(i) * f;
    const g1 = hash1(i + 1) * (f - 1);
    return (g0 + u * (g1 - g0)) * 2.0;
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`Failed to load ${src}`));
      img.src = src;
    });
  }

  function loadFallbackBgScript() {
    return new Promise((resolve, reject) => {
      if (window.__POND_BG_DATA_URL__) {
        resolve(window.__POND_BG_DATA_URL__);
        return;
      }
      const script = document.createElement("script");
      script.src = "assets/pond-bg-fallback.js";
      script.onload = () => {
        if (window.__POND_BG_DATA_URL__) {
          resolve(window.__POND_BG_DATA_URL__);
        } else {
          reject(new Error("Fallback background data missing"));
        }
      };
      script.onerror = () => reject(new Error("Failed to load fallback background script"));
      document.head.appendChild(script);
    });
  }

  function compileShader(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const info = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error(`Shader compile error: ${info}`);
    }
    return shader;
  }

  function createProgram(vsSource, fsSource) {
    const vs = compileShader(gl.VERTEX_SHADER, vsSource);
    const fs = compileShader(gl.FRAGMENT_SHADER, fsSource);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const info = gl.getProgramInfoLog(prog);
      gl.deleteProgram(prog);
      throw new Error(`Program link error: ${info}`);
    }
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return prog;
  }

  function createTexture(width, height, data = null, mipmap = false) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
      mipmap ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    if (data instanceof HTMLImageElement || data instanceof HTMLCanvasElement) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, data);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    }
    if (mipmap) {
      gl.generateMipmap(gl.TEXTURE_2D);
    }
    return tex;
  }

  function createFBO(width, height) {
    const tex = createTexture(width, height, null, false);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fbo, tex, width, height };
  }

  function disposeFBO(fboObj) {
    if (!fboObj) return;
    gl.deleteFramebuffer(fboObj.fbo);
    gl.deleteTexture(fboObj.tex);
  }

  function allocateRenderTargets() {
    disposeFBO(sceneFBO);
    disposeFBO(shadowFBO);
    disposeFBO(blurFBO);
    if (rippleTex) gl.deleteTexture(rippleTex);

    const sceneScale = isFullScreenMobile ? 1.5 : SCENE_SCALE;
    const shadowW = Math.max(96, Math.round(pondW * 0.5));
    const shadowH = Math.max(96, Math.round(pondH * 0.5));
    sceneFBO = createFBO(Math.round(pondW * sceneScale), Math.round(pondH * sceneScale));
    shadowFBO = createFBO(shadowW, shadowH);
    blurFBO = createFBO(shadowW, shadowH);
    rippleTex = createTexture(simW, simH, null, false);
    rippleDirty = true;
  }

  function initShaders() {
    const fullscreenVS = `#version 300 es
      layout(location = 0) in vec2 a_pos;
      out vec2 v_uv;
      void main() {
        v_uv = a_pos * 0.5 + 0.5;
        gl_Position = vec4(a_pos, 0.0, 1.0);
      }
    `;

    // Pond floor shader: renders pond-background.png (with seamless self-sampled mossy water extension on mobile)
    const bgFS = `#version 300 es
      precision highp float;
      in vec2 v_uv;
      uniform sampler2D u_bgTex;
      uniform vec4 u_bgRect;     // normalized top-down rect (x, y, w, h)
      uniform vec2 u_pondSize;
      uniform float u_fullScreen;
      uniform float u_rotateBg;
      out vec4 outColor;

      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5453);
        float b = fract(sin(dot(i + vec2(1.0, 0.0), vec2(127.1, 311.7))) * 43758.5453);
        float c = fract(sin(dot(i + vec2(0.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
        float d = fract(sin(dot(i + vec2(1.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      vec3 gradePondPixel(vec3 rgb) {
        float lum = dot(rgb, vec3(0.299, 0.587, 0.114));
        float warmTone =
          clamp((rgb.r - rgb.g + 0.031) / 0.078, 0.0, 1.0) *
          clamp((rgb.r - rgb.b - 0.070) / 0.094, 0.0, 1.0) *
          clamp((lum - 0.24) / 0.16, 0.0, 1.0);
        vec3 waterCol = rgb * vec3(0.86, 0.99, 0.95);
        vec3 stoneCol = rgb * vec3(0.98, 0.99, 0.96);
        return mix(waterCol, stoneCol, warmTone);
      }

      void main() {
        vec2 texUv = vec2(v_uv.x, 1.0 - v_uv.y);
        vec2 bUv = (texUv - u_bgRect.xy) / u_bgRect.zw;

        vec4 c = vec4(0.0);
        if (bUv.x >= 0.0 && bUv.x <= 1.0 && bUv.y >= 0.0 && bUv.y <= 1.0) {
          vec2 sampleBUv = u_rotateBg > 0.5 ? vec2(bUv.y, 1.0 - bUv.x) : bUv;
          c = texture(u_bgTex, sampleBUv);
        }

        vec3 graded = gradePondPixel(c.rgb);

        if (u_fullScreen < 0.5) {
          if (c.a <= 0.001) {
            outColor = vec4(0.0);
            return;
          }
          outColor = vec4(graded * c.a, c.a);
          return;
        }

        // Smoothly fill any tiny rounded-corner transparency on mobile with sampled interior water
        vec2 worldPt = texUv * u_pondSize * 0.0045;
        vec2 tileUv = vec2(
          0.50 + 0.14 * sin(worldPt.x * 2.1 + 0.7 * vnoise(worldPt * 3.2)),
          0.50 + 0.14 * cos(worldPt.y * 2.1 + 0.7 * vnoise(worldPt * 3.2 + 19.3))
        );
        vec3 bgWater = texture(u_bgTex, tileUv).rgb;
        vec3 gradedWater = gradePondPixel(bgWater);

        vec3 finalBed = mix(gradedWater, graded, c.a);
        outColor = vec4(finalBed, 1.0);
      }
    `;

    // Koi skeletal mesh shader: 3D cylindrical body shading + underwater atmospheric blending + feathered fins
    const koiVS = `#version 300 es
      layout(location = 0) in vec2 a_pos;
      layout(location = 1) in vec2 a_uv;
      uniform vec2 u_pondSize;
      uniform vec2 u_offset;
      out vec2 v_uv;
      void main() {
        v_uv = a_uv;
        vec2 ndc = ((a_pos + u_offset) / u_pondSize) * 2.0 - 1.0;
        gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
      }
    `;

    const koiFS = `#version 300 es
      precision highp float;
      in vec2 v_uv;
      uniform sampler2D u_koiTex;
      uniform float u_isShadow;
      out vec4 outColor;
      void main() {
        vec4 c = texture(u_koiTex, v_uv);
        if (c.a <= 0.004) discard;

        float u = 1.0 - v_uv.x;
        float v = abs(v_uv.y - 0.5) * 2.0;

        float tailFade = 1.0 - 0.36 * smoothstep(0.68, 0.96, u);
        float wingFade = 1.0 - 0.30 * smoothstep(0.46, 0.92, v);
        float alpha = c.a * min(tailFade, wingFade);

        if (u_isShadow > 0.5) {
          outColor = vec4(0.0, 0.0, 0.0, alpha);
          return;
        }

        float torsoMask = 1.0 - smoothstep(0.62, 0.80, u);
        float dorsalGlow = 0.08 * (1.0 - smoothstep(0.0, 0.24, v)) * torsoMask;
        float flankShade = 1.0 - 0.26 * smoothstep(0.16, 0.48, v) * torsoMask;
        float tailShade = 1.0 - 0.12 * smoothstep(0.60, 0.95, u);

        vec3 lit = c.rgb * (flankShade * tailShade) + vec3(dorsalGlow);
        vec3 waterTint = vec3(0.21, 0.40, 0.31);
        float scatter = 0.13 + 0.08 * smoothstep(0.65, 0.98, u);
        vec3 submerged = mix(lit, waterTint, scatter);

        outColor = vec4(submerged * alpha, alpha);
      }
    `;

    // Separable Gaussian blur shader for soft 3D ground shadows beneath the koi
    const blurFS = `#version 300 es
      precision highp float;
      in vec2 v_uv;
      uniform sampler2D u_tex;
      uniform vec2 u_dir;
      uniform float u_alphaMult;
      out vec4 outColor;
      void main() {
        if (abs(u_dir.x) + abs(u_dir.y) < 1e-6) {
          float a = texture(u_tex, v_uv).a * u_alphaMult;
          outColor = vec4(vec3(0.01, 0.04, 0.025) * a, a);
          return;
        }
        float weights[5] = float[](0.227027, 0.1945946, 0.1216216, 0.054054, 0.016216);
        vec4 acc = texture(u_tex, v_uv) * weights[0];
        for (int i = 1; i < 5; i++) {
          vec2 off = u_dir * float(i);
          acc += texture(u_tex, v_uv + off) * weights[i];
          acc += texture(u_tex, v_uv - off) * weights[i];
        }
        outColor = vec4(vec3(0.01, 0.04, 0.025) * (acc.a * u_alphaMult), acc.a * u_alphaMult);
      }
    `;

    const waterVS = `#version 300 es
      layout(location = 0) in vec2 a_pos;
      uniform vec4 u_pondViewRect;
      out vec2 v_uv;
      void main() {
        vec2 quadUv = a_pos * 0.5 + 0.5;
        v_uv = quadUv;
        vec2 screenUv = vec2(
          u_pondViewRect.x + quadUv.x * u_pondViewRect.z,
          (1.0 - u_pondViewRect.y - u_pondViewRect.w) + quadUv.y * u_pondViewRect.w
        );
        gl_Position = vec4(screenUv * 2.0 - 1.0, 0.0, 1.0);
      }
    `;

    // Full-resolution water surface shader (supports desktop framed vignette and full-screen mobile)
    const waterFS = `#version 300 es
      precision highp float;
      in vec2 v_uv;
      uniform sampler2D u_sceneTex;
      uniform sampler2D u_bgTex;
      uniform sampler2D u_rippleTex;
      uniform vec2 u_pondSize;
      uniform vec2 u_simSize;
      uniform vec4 u_bgRect;
      uniform float u_fullScreen;
      uniform float u_time;
      uniform vec4 u_clickRings[6]; // xy = simPos, z = age, w = duration
      out vec4 outColor;

      vec2 hash22(vec2 p) {
        p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
        return fract(sin(p) * 43758.5453);
      }

      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5453);
        float b = fract(sin(dot(i + vec2(1.0, 0.0), vec2(127.1, 311.7))) * 43758.5453);
        float c = fract(sin(dot(i + vec2(0.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
        float d = fract(sin(dot(i + vec2(1.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      vec2 fbmWarp(vec2 p, float t) {
        float n1 = vnoise(p + vec2(t * 0.14, -t * 0.11));
        float n2 = vnoise(p * 1.9 + vec2(-t * 0.18, t * 0.13) + 17.3);
        float m1 = vnoise(p + vec2(-t * 0.12, t * 0.15) + 41.7);
        float m2 = vnoise(p * 1.9 + vec2(t * 0.16, -t * 0.14) + 73.1);
        return vec2(n1 * 0.65 + n2 * 0.35 - 0.5, m1 * 0.65 + m2 * 0.35 - 0.5);
      }

      float voronoiCaustic(vec2 p, float t, float speed, float spread) {
        vec2 n = floor(p);
        vec2 f = fract(p);
        float d1 = 8.0;
        float d2 = 8.0;

        for (int j = -1; j <= 1; j++) {
          for (int i = -1; i <= 1; i++) {
            vec2 g = vec2(float(i), float(j));
            vec2 o = hash22(n + g);
            o = 0.5 + 0.34 * sin(t * speed * (0.65 + 0.45 * o) + 6.2831 * o);
            vec2 r = g + o - f;
            float d = dot(r, r);
            if (d < d1) {
              d2 = d1;
              d1 = d;
            } else if (d < d2) {
              d2 = d;
            }
          }
        }
        float edge = sqrt(d2) - sqrt(d1);
        float wideGlow = exp(-(edge * edge) * (spread * 0.48));
        float softCore = exp(-(edge * edge) * (spread * 2.55));
        return wideGlow * 0.44 + softCore * 0.56;
      }

      float samplePondAlpha(vec2 texUv) {
        if (u_fullScreen > 0.5) return 1.0;
        vec2 bUv = (texUv - u_bgRect.xy) / u_bgRect.zw;
        if (bUv.x < 0.0 || bUv.x > 1.0 || bUv.y < 0.0 || bUv.y > 1.0) return 0.0;
        return texture(u_bgTex, bUv).a;
      }

      void main() {
        vec2 texUv = vec2(v_uv.x, 1.0 - v_uv.y);
        float baseAlpha = samplePondAlpha(texUv);
        if (baseAlpha <= 0.002) {
          outColor = vec4(0.0);
          return;
        }

        // 1. Sample 2D height-field wave gradient (top-down texUv matches cursor & fish)
        vec2 hGrad = (texture(u_rippleTex, texUv).rg - 0.5) * 260.0;

        // 2. Subtle always-running ambient surface ripples
        vec2 simPos = texUv * u_simSize;
        float a0 = 0.048 * simPos.x + 0.026 * simPos.y + 1.05 * u_time;
        float a1 = -0.033 * simPos.x + 0.052 * simPos.y + 0.82 * u_time;
        float a2 = 0.065 * simPos.x - 0.041 * simPos.y + 1.32 * u_time;
        vec2 ambGrad = vec2(
          0.34 * cos(a0) - 0.22 * cos(a1) + 0.30 * cos(a2),
          0.19 * cos(a0) + 0.32 * cos(a1) - 0.20 * cos(a2)
        );

        vec2 grad = hGrad + ambGrad;

        // 3. Fast-expanding click shockwave rings
        for (int k = 0; k < 6; k++) {
          vec4 ring = u_clickRings[k];
          if (ring.w > 0.0 && ring.z < ring.w) {
            float radius = 5.0 + ring.z * 145.0;
            float band = 6.8;
            vec2 deltaVec = simPos - ring.xy;
            float dist = length(deltaVec);
            float d = dist - radius;
            if (abs(d) < band) {
              float life = 1.0 - ring.z / ring.w;
              float norm = d / band;
              float env = 0.5 * (1.0 + cos(3.14159265 * norm));
              float slope = -sin(3.14159265 * norm) * env * 76.0 * life * life;
              vec2 dir = dist > 0.001 ? deltaVec / dist : vec2(0.0);
              grad += dir * slope;
            }
          }
        }

        // 4. Softly saturated refraction offset over the entire underwater scene
        vec2 rawDisp = grad * 0.12;
        float maxDisp = 4.4;
        vec2 dispPx = (rawDisp * maxDisp) / (maxDisp + abs(rawDisp));
        vec2 dispUv = dispPx / u_pondSize;

        vec2 sampleUv = clamp(v_uv + vec2(dispUv.x, -dispUv.y), 0.0, 1.0);
        vec2 sampleTexUv = vec2(sampleUv.x, 1.0 - sampleUv.y);
        if (samplePondAlpha(sampleTexUv) < 0.18) {
          sampleUv = v_uv;
        }
        vec4 sceneSample = texture(u_sceneTex, sampleUv);
        vec3 sceneRgb = sceneSample.a > 0.001 ? sceneSample.rgb / sceneSample.a : vec3(0.0);

        // 5. Scale-consistent organic water caustics
        vec2 cUv = (texUv * u_pondSize) / vec2(118.0, 118.0) + dispPx * 0.012;
        vec2 wOffset = fbmWarp(cUv * 1.25, u_time) * 0.80;
        float cMain = voronoiCaustic(cUv + wOffset, u_time, 0.56, 16.5);
        float cSub = voronoiCaustic(cUv * 1.32 - wOffset * 0.65 + vec2(4.2, 1.9), u_time, -0.44, 10.5);

        float cloud = 0.62 + 0.58 * vnoise(cUv * 2.1 + vec2(u_time * 0.18, -u_time * 0.14));
        float caustic = clamp((cMain * 0.80 + cSub * 0.22) * cloud, 0.0, 1.2);

        float poolShade = mix(0.81, 1.03, smoothstep(0.05, 0.50, caustic));
        vec3 shadedScene = sceneRgb * poolShade;

        float shimmer = pow(caustic, 1.18);
        vec3 glowRgb = vec3(shimmer * 0.26, shimmer * 0.30, shimmer * 0.25) * (1.0 - sceneRgb * 0.44);

        // 6. Specular water wave highlights (crisp on clicks & ambient drops)
        float spec = (-grad.x * 0.707 - grad.y * 0.707) / 255.0;
        float highlight = spec > 0.0 ? min(0.40, spec * 1.12) : max(-0.14, spec * 0.52);

        vec3 finalRgb = clamp(shadedScene + glowRgb + vec3(0.94, 0.99, 0.96) * highlight, 0.0, 1.0);
        outColor = vec4(finalRgb * baseAlpha, baseAlpha);
      }
    `;

    const pelletVS = `#version 300 es
      layout(location = 0) in vec2 a_pos;
      uniform vec2 u_viewSize;
      uniform vec2 u_worldPos;
      uniform float u_radius;
      out vec2 v_local;
      void main() {
        v_local = a_pos;
        vec2 wp = u_worldPos + a_pos * u_radius;
        vec2 ndc = (wp / u_viewSize) * 2.0 - 1.0;
        gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
      }
    `;

    const pelletFS = `#version 300 es
      precision highp float;
      in vec2 v_local;
      uniform vec3 u_color;
      uniform float u_alpha;
      uniform float u_isShadow;
      uniform float u_seed;
      uniform float u_rot;
      uniform float u_submerge; // 0 = airborne, >0 = submerged in water
      out vec4 outColor;
      void main() {
        float c = cos(u_rot);
        float s = sin(u_rot);
        vec2 rp = vec2(v_local.x * c - v_local.y * s, v_local.x * s + v_local.y * c);
        rp.y *= 1.26;
        float ang = atan(rp.y, rp.x);
        float lump = 1.0 + 0.14 * sin(ang * 3.0 + u_seed) + 0.08 * cos(ang * 5.0 - u_seed * 1.9);
        float dist = length(rp) / (0.76 * lump);

        if (u_isShadow > 0.5) {
          float a = smoothstep(1.05, 0.15, dist) * u_alpha;
          if (a <= 0.004) discard;
          outColor = vec4(vec3(0.01, 0.04, 0.02) * a, a);
          return;
        }
        if (dist > 1.0) discard;

        float edgeMask = smoothstep(1.0, 0.72, dist);
        // Subtle 3D granule grain & directional sunlight shading (matte, non-circular organic pellet)
        float grain = fract(sin(dot(floor(rp * 8.0) + u_seed, vec2(12.9898, 78.233))) * 43758.5453);
        vec3 normal = normalize(vec3(rp.x, -rp.y, sqrt(max(0.05, 1.0 - min(0.95, dist * dist)))));
        vec3 lightDir = normalize(vec3(-0.48, 0.52, 0.70));
        float diff = 0.50 + 0.60 * max(0.0, dot(normal, lightDir)) + (grain - 0.5) * 0.16;
        vec3 pelletCol = u_color * diff;

        // Underwater tinting & softening as pellet plunges below surface
        vec3 waterTint = vec3(0.14, 0.35, 0.27);
        vec3 submergedCol = mix(pelletCol, waterTint, clamp(u_submerge * 0.58, 0.0, 0.58));
        float finalAlpha = edgeMask * u_alpha * (1.0 - clamp(u_submerge * 0.22, 0.0, 0.25));
        if (finalAlpha <= 0.004) discard;
        outColor = vec4(submergedCol * finalAlpha, finalAlpha);
      }
    `;

    // Floating lotus pads & flowers shader (handles water contact shadow, gentle rim meniscus sheen, and daylight integration)
    const lotusVS = `#version 300 es
      layout(location = 0) in vec2 a_pos;
      uniform vec2 u_viewSize;
      uniform vec2 u_center;
      uniform vec2 u_size;
      uniform float u_angle;
      out vec2 v_uv;
      out vec2 v_worldPos;
      void main() {
        vec2 quad = a_pos * 0.5;
        float c = cos(u_angle);
        float s = sin(u_angle);
        vec2 local = quad * u_size;
        vec2 rot = vec2(local.x * c - local.y * s, local.x * s + local.y * c);
        vec2 world = u_center + rot;
        v_uv = vec2(quad.x + 0.5, 0.5 - quad.y);
        v_worldPos = world;
        vec2 ndc = (world / u_viewSize) * 2.0 - 1.0;
        gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
      }
    `;

    const lotusFS = `#version 300 es
      precision highp float;
      in vec2 v_uv;
      in vec2 v_worldPos;
      uniform sampler2D u_tex;
      uniform float u_isShadow;
      uniform float u_isFlower;
      uniform float u_shadowAlpha;
      uniform float u_time;
      uniform float u_seed;
      uniform float u_hover;
      uniform vec4 u_pondRect;
      out vec4 outColor;

      void main() {
        vec4 c = texture(u_tex, v_uv);

        if (u_isShadow > 0.5) {
          // Soft dark olive-teal water shadow (or delicate translucent concentric rim ripple when u_shadowAlpha < 0.2)
          if (u_shadowAlpha < 0.2) {
            float waveSpeed = 0.28 + u_hover * 0.14;
            float wavePhase = fract(u_time * waveSpeed + u_seed * 0.17);
            float expand = 0.025 + wavePhase * (0.095 + u_hover * 0.035);
            vec2 uRing = clamp((v_uv - 0.5) / (1.0 + expand) + 0.5, 0.0, 1.0);
            vec2 uInner = clamp((v_uv - 0.5) / (0.985 + wavePhase * 0.06) + 0.5, 0.0, 1.0);
            float aOuter = texture(u_tex, uRing).a;
            float aInner = texture(u_tex, uInner).a;
            float ringMask = clamp(aOuter - aInner, 0.0, 1.0) * (1.0 - wavePhase);
            if (ringMask <= 0.006) discard;
            float a = ringMask * (u_shadowAlpha + u_hover * 0.09) * 1.35;
            outColor = vec4(vec3(0.45, 0.68, 0.56) * a, a);
            return;
          }
          vec2 px = vec2(1.6) / vec2(textureSize(u_tex, 0));
          float blurA =
            c.a * 0.36 +
            texture(u_tex, clamp(v_uv + vec2(px.x, 0.0), 0.0, 1.0)).a * 0.16 +
            texture(u_tex, clamp(v_uv - vec2(px.x, 0.0), 0.0, 1.0)).a * 0.16 +
            texture(u_tex, clamp(v_uv + vec2(0.0, px.y), 0.0, 1.0)).a * 0.16 +
            texture(u_tex, clamp(v_uv - vec2(0.0, px.y), 0.0, 1.0)).a * 0.16;
          if (blurA <= 0.004) discard;
          float a = blurA * u_shadowAlpha;
          outColor = vec4(vec3(0.012, 0.052, 0.032) * a, a);
          return;
        }

        if (c.a <= 0.008) discard;

        // Subtle synchronized natural daylight warmth matching garden sun cycle
        float dayTheta = 0.45 + u_time * 0.024;
        vec2 center = u_pondRect.xy + u_pondRect.zw * 0.5;
        vec2 rel = (v_worldPos - center) / max(u_pondRect.zw, vec2(1.0));
        float lightWave = 0.5 + 0.5 * sin(rel.x * 2.1 - rel.y * 1.4 + cos(dayTheta) * 1.8);
        vec3 shadeMul = vec3(0.84, 0.90, 0.87);
        vec3 sunMul = u_isFlower > 0.5 ? vec3(1.08, 1.06, 1.01) : vec3(1.07, 1.08, 0.96);
        vec3 lightTint = mix(shadeMul, sunMul, 0.52 + 0.48 * lightWave);

        // Gentle radial daylight rim & center shading so petals & waxy pads sit naturally in 3D daylight
        vec2 centered = v_uv - 0.5;
        float edgeDist = length(centered) * 2.0;
        vec3 col = c.rgb * lightTint * (1.0 + u_hover * 0.09);
        if (u_isFlower > 0.5) {
          float petalLift = 1.0 + 0.05 * (1.0 - smoothstep(0.0, 0.85, edgeDist));
          col *= petalLift;
        } else {
          // Subtle moist meniscus darken along outer rim of floating leaf
          float rimWet = 1.0 - 0.10 * smoothstep(0.78, 0.98, edgeDist);
          col *= rimWet;
        }
        col = clamp(col, 0.0, 1.0);
        outColor = vec4(col * c.a, c.a);
      }
    `;

    bgProgram = createProgram(fullscreenVS, bgFS);
    koiProgram = createProgram(koiVS, koiFS);
    blurProgram = createProgram(fullscreenVS, blurFS);
    waterProgram = createProgram(waterVS, waterFS);
    pelletProgram = createProgram(pelletVS, pelletFS);
    lotusProgram = createProgram(lotusVS, lotusFS);

    bgU = {
      bgTex: gl.getUniformLocation(bgProgram, "u_bgTex"),
      bgRect: gl.getUniformLocation(bgProgram, "u_bgRect"),
      pondSize: gl.getUniformLocation(bgProgram, "u_pondSize"),
      fullScreen: gl.getUniformLocation(bgProgram, "u_fullScreen"),
      rotateBg: gl.getUniformLocation(bgProgram, "u_rotateBg"),
    };
    koiU = {
      pondSize: gl.getUniformLocation(koiProgram, "u_pondSize"),
      offset: gl.getUniformLocation(koiProgram, "u_offset"),
      isShadow: gl.getUniformLocation(koiProgram, "u_isShadow"),
      koiTex: gl.getUniformLocation(koiProgram, "u_koiTex"),
    };
    blurU = {
      tex: gl.getUniformLocation(blurProgram, "u_tex"),
      dir: gl.getUniformLocation(blurProgram, "u_dir"),
      alphaMult: gl.getUniformLocation(blurProgram, "u_alphaMult"),
    };
    waterU = {
      pondViewRect: gl.getUniformLocation(waterProgram, "u_pondViewRect"),
      sceneTex: gl.getUniformLocation(waterProgram, "u_sceneTex"),
      bgTex: gl.getUniformLocation(waterProgram, "u_bgTex"),
      rippleTex: gl.getUniformLocation(waterProgram, "u_rippleTex"),
      pondSize: gl.getUniformLocation(waterProgram, "u_pondSize"),
      simSize: gl.getUniformLocation(waterProgram, "u_simSize"),
      bgRect: gl.getUniformLocation(waterProgram, "u_bgRect"),
      fullScreen: gl.getUniformLocation(waterProgram, "u_fullScreen"),
      time: gl.getUniformLocation(waterProgram, "u_time"),
      clickRings: gl.getUniformLocation(waterProgram, "u_clickRings"),
    };
    pelletU = {
      viewSize: gl.getUniformLocation(pelletProgram, "u_viewSize"),
      worldPos: gl.getUniformLocation(pelletProgram, "u_worldPos"),
      radius: gl.getUniformLocation(pelletProgram, "u_radius"),
      color: gl.getUniformLocation(pelletProgram, "u_color"),
      alpha: gl.getUniformLocation(pelletProgram, "u_alpha"),
      isShadow: gl.getUniformLocation(pelletProgram, "u_isShadow"),
      seed: gl.getUniformLocation(pelletProgram, "u_seed"),
      rot: gl.getUniformLocation(pelletProgram, "u_rot"),
      submerge: gl.getUniformLocation(pelletProgram, "u_submerge"),
    };
    lotusU = {
      viewSize: gl.getUniformLocation(lotusProgram, "u_viewSize"),
      center: gl.getUniformLocation(lotusProgram, "u_center"),
      size: gl.getUniformLocation(lotusProgram, "u_size"),
      angle: gl.getUniformLocation(lotusProgram, "u_angle"),
      tex: gl.getUniformLocation(lotusProgram, "u_tex"),
      isShadow: gl.getUniformLocation(lotusProgram, "u_isShadow"),
      isFlower: gl.getUniformLocation(lotusProgram, "u_isFlower"),
      shadowAlpha: gl.getUniformLocation(lotusProgram, "u_shadowAlpha"),
      time: gl.getUniformLocation(lotusProgram, "u_time"),
      seed: gl.getUniformLocation(lotusProgram, "u_seed"),
      hover: gl.getUniformLocation(lotusProgram, "u_hover"),
      pondRect: gl.getUniformLocation(lotusProgram, "u_pondRect"),
    };

    quadVAO = gl.createVertexArray();
    gl.bindVertexArray(quadVAO);
    const quadBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW
    );
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    allocateRenderTargets();
    glInitialized = true;
  }

  function createKoiMeshBuffers() {
    const vertCount = (MESH_COLS + 1) * (MESH_ROWS + 1);
    const positions = new Float32Array(vertCount * 2);
    const uvs = new Float32Array(vertCount * 2);

    let ptr = 0;
    for (let r = 0; r <= MESH_ROWS; r++) {
      const tv = r / MESH_ROWS;
      for (let c = 0; c <= MESH_COLS; c++) {
        const tu = c / MESH_COLS;
        uvs[ptr] = tu;
        uvs[ptr + 1] = tv;
        ptr += 2;
      }
    }

    const indices = [];
    const stride = MESH_COLS + 1;
    for (let r = 0; r < MESH_ROWS; r++) {
      for (let c = 0; c < MESH_COLS; c++) {
        const i00 = r * stride + c;
        const i10 = i00 + 1;
        const i01 = i00 + stride;
        const i11 = i01 + 1;
        indices.push(i00, i01, i10, i10, i01, i11);
      }
    }

    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);

    const posBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, positions.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    const uvBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
    gl.bufferData(gl.ARRAY_BUFFER, uvs, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);

    const idxBuf = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);

    gl.bindVertexArray(null);

    return {
      vao,
      posBuf,
      positions,
      indexCount: indices.length,
    };
  }

  function rebuildWaterMask() {
    if (isFullScreenMobile || !baseMaskAlpha) {
      waterMask.fill(1);
      return;
    }
    for (let sy = 0; sy < simH; sy++) {
      const py = clamp(Math.round(sy * SIM_SCALE), 0, BASE_POND_H - 1);
      for (let sx = 0; sx < simW; sx++) {
        const px = clamp(Math.round(sx * SIM_SCALE), 0, BASE_POND_W - 1);
        waterMask[sy * simW + sx] = baseMaskAlpha[py * BASE_POND_W + px] > 24 ? 1 : 0;
      }
    }
  }

  function updateLayoutGeometry(newW, newH, fullScreen) {
    const dimsChanged = newW !== pondW || newH !== pondH || fullScreen !== isFullScreenMobile;
    if (!dimsChanged) return;

    const oldW = pondW;
    const oldH = pondH;

    pondW = newW;
    pondH = newH;
    isFullScreenMobile = fullScreen;
    simW = Math.max(120, Math.round(pondW / SIM_SCALE));
    simH = Math.max(120, Math.round(pondH / SIM_SCALE));

    if (!isFullScreenMobile) {
      rotateBg90 = false;
      bgRect = { x: 0, y: 0, w: pondW, h: pondH };
      activeObstacles = BASE_OBSTACLES.slice();
    } else {
      // Cover-fit dedicated 309x500 portrait pond-background-mobile.png seamlessly across mobile screen
      rotateBg90 = false;
      const scale = Math.max(pondW / MOBILE_BG_W, pondH / MOBILE_BG_H);
      const bw = MOBILE_BG_W * scale;
      const bh = MOBILE_BG_H * scale;
      const bx = (pondW - bw) * 0.5;
      const by = (pondH - bh) * 0.5;
      bgRect = { x: bx, y: by, w: bw, h: bh };

      activeObstacles = MOBILE_OBSTACLES.map((o) => ({
        x: bx + o.x * scale,
        y: by + o.y * scale,
        r: o.r * scale,
      }));
    }

    prevH = new Float32Array(simW * simH);
    currH = new Float32Array(simW * simH);
    waterMask = new Uint8Array(simW * simH);
    rippleTexBytes = new Uint8Array(simW * simH * 4);
    for (let i = 0; i < rippleTexBytes.length; i += 4) {
      rippleTexBytes[i] = 128;
      rippleTexBytes[i + 1] = 128;
      rippleTexBytes[i + 3] = 255;
    }
    rebuildWaterMask();

    if (glInitialized) {
      allocateRenderTargets();
    }

    if (ready) {
      // Keep koi positions & targets scaled smoothly inside the new pond dimensions
      const sx = pondW / oldW;
      const sy = pondH / oldH;
      for (const koi of kois) {
        koi.x = clamp(koi.x * sx, 60, pondW - 60);
        koi.y = clamp(koi.y * sy, 58, pondH - 58);
        koi.targetX = clamp(koi.targetX * sx, 75, pondW - 75);
        koi.targetY = clamp(koi.targetY * sy, 75, pondH - 75);
      }
    }
  }

  async function initBackground() {
    let img = await loadImage("assets/pond-background.png");
    const off = document.createElement("canvas");
    off.width = BASE_POND_W;
    off.height = BASE_POND_H;
    const offCtx = off.getContext("2d");
    offCtx.drawImage(img, 0, 0, BASE_POND_W, BASE_POND_H);

    let imgData;
    try {
      imgData = offCtx.getImageData(0, 0, BASE_POND_W, BASE_POND_H);
    } catch (_securityErr) {
      const dataUrl = await loadFallbackBgScript();
      img = await loadImage(dataUrl);
      offCtx.clearRect(0, 0, BASE_POND_W, BASE_POND_H);
      offCtx.drawImage(img, 0, 0, BASE_POND_W, BASE_POND_H);
      imgData = offCtx.getImageData(0, 0, BASE_POND_W, BASE_POND_H);
    }

    const rawBg = imgData.data;
    baseMaskAlpha = new Uint8Array(BASE_POND_W * BASE_POND_H);
    for (let i = 0; i < BASE_POND_W * BASE_POND_H; i++) {
      baseMaskAlpha[i] = rawBg[i * 4 + 3];
    }
    rebuildWaterMask();

    bgTex = createTexture(BASE_POND_W, BASE_POND_H, img, false);

    const mobileImg = await loadImage("assets/pond-background-mobile.png");
    bgMobileTex = createTexture(mobileImg.width, mobileImg.height, mobileImg, false);
  }

  async function initKois() {
    const loaded = await Promise.all(
      KOI_SPECS.map(async (spec, idx) => {
        const img = await loadImage(spec.src);
        const tex = createTexture(img.width, img.height, img, true);
        const mesh = createKoiMeshBuffers();
        const sx = pondW / BASE_POND_W;
        const sy = pondH / BASE_POND_H;
        return {
          ...spec,
          id: idx,
          w: spec.baseW * KOI_SIZE_MULT,
          h: spec.baseH * KOI_SIZE_MULT,
          px: spec.pivotX * KOI_SIZE_MULT,
          py: spec.pivotY * KOI_SIZE_MULT,
          tex,
          mesh,
          x: spec.startX * sx,
          y: spec.startY * sy,
          angle: spec.startAngle,
          angVel: 0,
          smoothTurnBend: 0,
          currentSpeed: spec.baseSpeed,
          swimPhase: spec.seed,
          finPhase: spec.seed * 0.7,
          noiseTime: spec.seed * 3.1,
          targetX: spec.initTargetX * sx,
          targetY: spec.initTargetY * sy,
          targetTimer: 0,
          slideDir: idx % 2 === 0 ? 1 : -1,
          rockSlideLock: 0,
          kickPhase: spec.seed * 0.5,
          burstTimer: 0,
          burstDuration: 2.2,
          burstPeakSpeed: 175,
          escapeAngle: spec.startAngle,
          scareCooldown: 0,
          wakeAccum: 0,
          stallTimer: 0,
          stallCheckX: spec.startX * sx,
          stallCheckY: spec.startY * sy,
          forageCooldown: 0,
          passThroughTimer: 0,
          spineX: new Float32Array(MESH_COLS + 1),
          spineY: new Float32Array(MESH_COLS + 1),
          spineNx: new Float32Array(MESH_COLS + 1),
          spineNy: new Float32Array(MESH_COLS + 1),
          spineTx: new Float32Array(MESH_COLS + 1),
          spineTy: new Float32Array(MESH_COLS + 1),
          rawY: new Float32Array(MESH_COLS + 1),
          localX: new Float32Array(MESH_COLS + 1),
          localY: new Float32Array(MESH_COLS + 1),
        };
      })
    );
    kois = loaded;
  }

  async function initLotus() {
    const texCache = new Map();
    const items = await Promise.all(
      LOTUS_SPECS.map(async (spec) => {
        let entry = texCache.get(spec.src);
        if (!entry) {
          const img = await loadImage(spec.src);
          entry = {
            tex: createTexture(img.width, img.height, img, true),
            aspect: img.width / Math.max(1, img.height),
          };
          texCache.set(spec.src, entry);
        }
        return {
          ...spec,
          tex: entry.tex,
          aspect: entry.aspect,
          x: 0,
          y: 0,
          w: 60,
          h: 60,
          angle: spec.desk.angle,
          rippleTimer: 0.35 + (spec.seed % 1.7),
          pushX: 0,
          pushY: 0,
          pushVx: 0,
          pushVy: 0,
          pushRot: 0,
          pushVRot: 0,
          hoverAmt: 0,
          hovered: false,
          hoverWaveCooldown: 0,
        };
      })
    );
    lotusItems = items;
  }

  let prevLotusPointerX = -9999;
  let prevLotusPointerY = -9999;

  function updateLotus(dt) {
    if (lotusItems.length === 0) return;
    const safeDt = Math.max(1e-4, dt);
    const pPondX = pointerActive ? pointerWorld.x - pondOffX : -9999;
    const pPondY = pointerActive ? pointerWorld.y - pondOffY : -9999;
    const hasPrevP = pointerActive && prevLotusPointerX > -5000;
    const pVx = hasPrevP ? (pPondX - prevLotusPointerX) / safeDt : 0;
    const pVy = hasPrevP ? (pPondY - prevLotusPointerY) / safeDt : 0;
    const pSpeed = Math.hypot(pVx, pVy);
    prevLotusPointerX = pointerActive ? pPondX : -9999;
    prevLotusPointerY = pointerActive ? pPondY : -9999;

    for (let i = 0; i < lotusItems.length; i++) {
      const item = lotusItems[i];
      const cfg = isFullScreenMobile ? item.mob : item.desk;
      const baseX = cfg.u * pondW;
      const baseY = cfg.v * pondH;

      item.hoverWaveCooldown = Math.max(0, item.hoverWaveCooldown - dt);

      // Damped spring settle if nudged by cursor/ripple or passing koi
      item.pushVx += (-item.pushX * 9.5 - item.pushVx * 3.8) * dt;
      item.pushVy += (-item.pushY * 9.5 - item.pushVy * 3.8) * dt;
      item.pushVRot += (-item.pushRot * 8.5 - item.pushVRot * 3.4) * dt;
      item.pushX += item.pushVx * dt;
      item.pushY += item.pushVy * dt;
      item.pushRot += item.pushVRot * dt;

      // Pointer hover interaction: gentle water parting drift, sway, buoyancy lift & rim ripples
      const hoverR = cfg.size * 0.68 + 14;
      const dxP = item.x - pPondX;
      const dyP = item.y - pPondY;
      const dP = Math.hypot(dxP, dyP);
      const isHover = pointerActive && dP <= hoverR;
      item.hoverAmt += ((isHover ? 1 : 0) - item.hoverAmt) * Math.min(1, safeDt * 9.0);

      if (pointerActive && dP < hoverR + 28 && dP > 0.5) {
        const proximity = 1 - dP / (hoverR + 28);
        const nx = dxP / dP;
        const ny = dyP / dP;
        // Soft water parting nudge away from pointer + pointer brush drag
        const repel = proximity * 145 * dt;
        item.pushVx += nx * repel + clamp(pVx, -220, 220) * proximity * 0.42 * dt;
        item.pushVy += ny * repel + clamp(pVy, -220, 220) * proximity * 0.42 * dt;

        // Gentle rotational tilt while cursor approaches or brushes off-center
        const torque = (nx * pVy - ny * pVx) * 0.0045 * proximity * dt;
        const hoverLean = Math.sin(simTime * 2.2 + item.seed) * 0.35 * proximity * dt;
        item.pushVRot += clamp(torque + hoverLean, -0.85, 0.85);
      }

      if (isHover && (!item.hovered || (pSpeed > 26 && item.hoverWaveCooldown <= 0))) {
        const edgeAng = dP > 1 ? Math.atan2(pPondY - item.y, pPondX - item.x) : item.seed;
        const rx = (item.x + Math.cos(edgeAng) * cfg.size * 0.44) / SIM_SCALE;
        const ry = (item.y + Math.sin(edgeAng) * cfg.size * 0.44) / SIM_SCALE;
        dropRipple(rx, ry, 7.6, item.kind === "flower" ? 115 : 95);
        item.pushVRot += (item.seed % 2 > 1 ? 1 : -1) * 0.55;
        item.hoverWaveCooldown = 0.24;
      }
      item.hovered = isHover;

      // Subtle wake nudge from nearby koi so leaves rock naturally in water
      for (let k = 0; k < kois.length; k++) {
        const koi = kois[k];
        const dx = item.x - koi.x;
        const dy = item.y - koi.y;
        const d = Math.hypot(dx, dy);
        const reach = cfg.size * 0.72 + 24;
        if (d < reach && d > 1) {
          const factor = (1 - d / reach) * (koi.currentSpeed / 65) * dt * 18;
          item.pushVx += (dx / d) * factor;
          item.pushVy += (dy / d) * factor;
          item.pushVRot += ((koi.id % 2 === 0 ? 1 : -1) * factor) * 0.012;
        }
      }

      const ph = item.seed;
      const driftX =
        Math.sin(simTime * 0.58 + ph) * item.drift[0] +
        Math.sin(simTime * 0.31 + ph * 1.7) * 0.9;
      const driftY =
        Math.cos(simTime * 0.49 + ph * 1.3) * item.drift[1] +
        Math.cos(simTime * 0.27 + ph) * 0.7;
      const bobScale = (1 + Math.sin(simTime * 0.85 + ph * 0.8) * 0.012) * (1 + item.hoverAmt * 0.055);

      item.x = baseX + driftX + item.pushX;
      item.y = baseY + driftY + item.pushY;
      item.w = cfg.size * bobScale;
      item.h = (cfg.size / item.aspect) * bobScale;
      item.angle =
        cfg.angle +
        Math.sin(simTime * 0.42 + ph * 0.9) * item.rotAmp +
        Math.sin(simTime * 0.21 + ph * 2.1) * (item.rotAmp * 0.45) +
        item.pushRot;

      // Gentle concentric water ripples pulsing softly around floating lily pads & lotus blooms
      item.rippleTimer -= dt;
      if (item.rippleTimer <= 0) {
        const ang = ph + simTime * 1.05;
        const rimR = (cfg.size * (item.kind === "pad" ? 0.52 : 0.45)) / SIM_SCALE;
        const sx = item.x / SIM_SCALE + Math.cos(ang) * rimR * 0.94;
        const sy = item.y / SIM_SCALE + Math.sin(ang) * rimR * 0.94;
        dropRipple(sx, sy, 6.8, item.kind === "pad" ? 42 : 28);
        item.rippleTimer = 1.25 + Math.random() * 1.15;
      }
    }
  }

  function isPointClearOfObstacles(x, y, margin = 28) {
    for (const obs of activeObstacles) {
      if (Math.hypot(x - obs.x, y - obs.y) < obs.r + margin) {
        return false;
      }
    }
    return true;
  }

  function isSegmentClearOfObstacles(x0, y0, x1, y1, margin = 16) {
    const steps = 6;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const px = x0 + (x1 - x0) * t;
      const py = y0 + (y1 - y0) * t;
      if (!isPointClearOfObstacles(px, py, margin)) return false;
    }
    return true;
  }

  function pickNewTarget(koi, preferredAngle = null, escapeMinDist = 0, forceSafeCenter = false) {
    let bestX = pondW * 0.5;
    let bestY = pondH * 0.5;
    let bestScore = -1e9;

    // On framed desktop garden, keep targets comfortably inside open water away from dead-end stone corners
    const overEdge = !isFullScreenMobile ? -56 : escapeMinDist > 0 ? -24 : 38;
    const minX = -overEdge;
    const maxX = pondW + overEdge;
    const minY = !isFullScreenMobile ? 54 : -overEdge;
    const maxY = !isFullScreenMobile ? pondH - 54 : pondH + overEdge;
    const preferBorder = preferredAngle === null && isFullScreenMobile && Math.random() < 0.45;

    for (let attempt = 0; attempt < 28; attempt++) {
      let cx;
      let cy;
      if (forceSafeCenter && attempt < 6) {
        cx = pondW * (0.28 + Math.random() * 0.44);
        cy = pondH * (0.28 + Math.random() * 0.44);
      } else if (preferredAngle !== null && attempt < 8) {
        const dist =
          escapeMinDist > 0
            ? escapeMinDist + Math.random() * 110
            : 145 + Math.random() * 160;
        cx = clamp(koi.x + Math.cos(preferredAngle) * dist, minX, maxX);
        cy = clamp(koi.y + Math.sin(preferredAngle) * dist, minY, maxY);
      } else if (preferBorder && attempt < 10) {
        const side = Math.floor(Math.random() * 4);
        if (side === 0) {
          cx = minX + Math.random() * 44;
          cy = 24 + Math.random() * (pondH - 48);
        } else if (side === 1) {
          cx = maxX - Math.random() * 44;
          cy = 24 + Math.random() * (pondH - 48);
        } else if (side === 2) {
          cx = 24 + Math.random() * (pondW - 48);
          cy = minY + Math.random() * 44;
        } else {
          cx = 24 + Math.random() * (pondW - 48);
          cy = maxY - Math.random() * 44;
        }
      } else {
        cx = minX + Math.random() * Math.max(40, maxX - minX);
        cy = minY + Math.random() * Math.max(40, maxY - minY);
      }

      if (!isPointClearOfObstacles(cx, cy, 34)) continue;
      const dSelf = Math.hypot(cx - koi.x, cy - koi.y);
      if (dSelf < 95) continue;

      let minOtherDist = 9999;
      for (const other of kois) {
        if (other === koi) continue;
        minOtherDist = Math.min(minOtherDist, Math.hypot(cx - other.targetX, cy - other.targetY));
      }

      const pathBonus = isSegmentClearOfObstacles(koi.x, koi.y, cx, cy, 18) ? 200 : 0;
      const score = dSelf * 0.72 + Math.min(minOtherDist, 250) + pathBonus;
      if (score > bestScore) {
        bestScore = score;
        bestX = cx;
        bestY = cy;
      }
    }

    koi.targetX = bestX;
    koi.targetY = bestY;
    koi.targetTimer = 0;
  }

  function clampDropToOpenWater(px, py) {
    const padX = isFullScreenMobile ? 34 : 58;
    const padY = isFullScreenMobile ? 34 : 56;
    let x = clamp(px, padX, pondW - padX);
    let y = clamp(py, padY, pondH - padY);
    for (let pass = 0; pass < 2; pass++) {
      for (const obs of activeObstacles) {
        const dx = x - obs.x;
        const dy = y - obs.y;
        const d = Math.hypot(dx, dy);
        const minD = obs.r + 40;
        if (d < minD) {
          const ang =
            d > 0.01
              ? Math.atan2(dy, dx)
              : Math.atan2(pondH * 0.5 - obs.y, pondW * 0.5 - obs.x);
          x = clamp(obs.x + Math.cos(ang) * minD, padX, pondW - padX);
          y = clamp(obs.y + Math.sin(ang) * minD, padY, pondH - padY);
        }
      }
    }
    return { x, y };
  }

  function spawnFoodPellets(clientX, clientY, packetKey = "takari") {
    const pos = clientToPond(clientX, clientY);
    if (!pos || !pos.inPond) return false;
    const spot = clampDropToOpenWater(pos.px, pos.py);
    const palette = FOOD_PALETTES[packetKey] || FOOD_PALETTES.takari;
    const count = 9 + Math.floor(Math.random() * 4);

    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spreadR = 3 + Math.random() * 20;
      const landSpot = clampDropToOpenWater(
        spot.x + Math.cos(ang) * spreadR,
        spot.y + Math.sin(ang) * spreadR
      );
      const airDelay = (i / count) * 0.16;
      const col = palette[i % palette.length];
      pellets.push({
        x: spot.x + (Math.random() - 0.5) * 6,
        y: spot.y + (Math.random() - 0.5) * 6,
        vx: (landSpot.x - spot.x) / 0.36,
        vy: (landSpot.y - spot.y) / 0.36,
        z: 62 + Math.random() * 24 + airDelay * 145,
        vz: -18 - Math.random() * 34,
        r: (isFullScreenMobile ? 2.1 : 2.35) * (0.80 + Math.random() * 0.38),
        color: col,
        seed: Math.random() * 31.4,
        rot: Math.random() * Math.PI * 2,
        rotVel: (Math.random() - 0.5) * 2.4,
        splashed: false,
        targetFloatZ: -2.5 - Math.random() * 4.5,
        bobPhase: Math.random() * Math.PI * 2,
        age: 0,
        eaten: false,
        eatAnim: 0,
        hunters: 0,
      });
    }
    return true;
  }

  function updatePellets(dt) {
    for (let i = pellets.length - 1; i >= 0; i--) {
      const p = pellets[i];
      p.age += dt;

      if (p.eaten) {
        p.eatAnim += dt / 0.22;
        if (p.eatAnim >= 1) {
          pellets.splice(i, 1);
        }
        continue;
      }

      p.rot += p.rotVel * dt;

      if (!p.splashed) {
        // Phase 1: Falling through air from held packet into water
        p.vz -= 660 * dt;
        p.z += p.vz * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.z <= 0) {
          p.splashed = true;
          p.vz *= 0.24; // Plunge momentum carries granule slightly underwater
          p.vx *= 0.18;
          p.vy *= 0.18;
          p.rotVel *= 0.25;
          const clamped = clampDropToOpenWater(p.x, p.y);
          p.x = clamped.x;
          p.y = clamped.y;
          dropRipple(p.x / SIM_SCALE, p.y / SIM_SCALE, 1.8, 28);
        }
      } else {
        // Phase 2: Subtle sinking plunge underwater followed by gentle buoyant suspension
        const buoyForce = (p.targetFloatZ - p.z) * 16.0;
        p.vz = (p.vz + buoyForce * dt) * Math.exp(-5.2 * dt);
        p.z = clamp(p.z + p.vz * dt, -26, 1.5);
        p.bobPhase += dt * 2.8;
        p.vx *= Math.exp(-3.4 * dt);
        p.vy *= Math.exp(-3.4 * dt);
        p.x += p.vx * dt + Math.sin(simTime * 0.75 + p.bobPhase) * 1.1 * dt;
        p.y += p.vy * dt + Math.cos(simTime * 0.65 + p.bobPhase * 1.1) * 0.9 * dt;
        const clamped = clampDropToOpenWater(p.x, p.y);
        p.x = clamped.x;
        p.y = clamped.y;
      }

      if (p.age > 36) {
        p.eaten = true;
      }
    }
  }

  function updateKois(dt) {
    // Keep desktop koi cleanly inside the stone rim & away from rock-wall pinch zones
    const outerLimit = isFullScreenMobile ? 76 : -28;
    const minBoundX = -outerLimit;
    const maxBoundX = pondW + outerLimit;
    const minBoundY = -outerLimit;
    const maxBoundY = pondH + outerLimit;

    for (let i = 0; i < pellets.length; i++) {
      pellets[i].hunters = 0;
    }

    for (let idx = 0; idx < kois.length; idx++) {
      const koi = kois[idx];
      koi.noiseTime += dt;
      koi.targetTimer += dt;
      if (koi.rockSlideLock > 0) koi.rockSlideLock = Math.max(0, koi.rockSlideLock - dt);
      if (koi.scareCooldown > 0) koi.scareCooldown = Math.max(0, koi.scareCooldown - dt);
      if (koi.forageCooldown > 0) koi.forageCooldown = Math.max(0, koi.forageCooldown - dt);
      if (koi.passThroughTimer > 0) koi.passThroughTimer = Math.max(0, koi.passThroughTimer - dt);

      // 1. Continuous natural kick-and-coast calm swimming (never stalls near 0 speed)
      koi.kickPhase += dt * (0.42 + 0.14 * (koi.seed % 3));
      const kickWave = Math.pow(0.5 + 0.5 * Math.sin(koi.kickPhase), 1.6);
      const calmTargetSpeed = koi.baseSpeed * (0.85 + 0.52 * kickWave);

      // Mouth & mid-head coordinates for smooth natural pellet capture without orbiting
      const snoutFwdSeek = Math.max(24, (koi.w - koi.px) * 0.72);
      const cosK = Math.cos(koi.angle);
      const sinK = Math.sin(koi.angle);
      const seekSnoutX = koi.x + cosK * snoutFwdSeek;
      const seekSnoutY = koi.y + sinK * snoutFwdSeek;
      const mouthMidX = koi.x + cosK * (snoutFwdSeek * 0.42);
      const mouthMidY = koi.y + sinK * (snoutFwdSeek * 0.42);

      // Consume any splashed pellet swept cleanly past a koi's mouth on approach
      if (pellets.length > 0 && koi.burstTimer <= 0.25) {
        for (let pi = 0; pi < pellets.length; pi++) {
          const p = pellets[pi];
          if (p.eaten || !p.splashed || p.z > 3.5) continue;
          const dTip = Math.hypot(p.x - seekSnoutX, p.y - seekSnoutY);
          const dMid = Math.hypot(p.x - mouthMidX, p.y - mouthMidY);
          if (dTip < 23 || dMid < 21) {
            p.eaten = true;
            p.eatAnim = 0;
            dropRipple(p.x / SIM_SCALE, p.y / SIM_SCALE, 2.2, 34);
            koi.swimPhase += 0.45;
            koi.passThroughTimer = Math.max(koi.passThroughTimer, 0.16);
          }
        }
      }

      // Detect nearest reachable pellet (respecting forageCooldown & spread across hunters so fish don't pile)
      let targetPellet = null;
      let pelletDist = 1e9;
      if (
        pellets.length > 0 &&
        koi.burstTimer <= 0.25 &&
        koi.forageCooldown <= 0 &&
        koi.passThroughTimer <= 0
      ) {
        let bestScore = 1e9;
        for (let pi = 0; pi < pellets.length; pi++) {
          const p = pellets[pi];
          if (p.eaten) continue;
          const d = Math.hypot(p.x - seekSnoutX, p.y - seekSnoutY);
          // Penalize pellets behind the fish or already claimed by multiple koi so flock spreads naturally
          const toPelletAng = Math.atan2(p.y - seekSnoutY, p.x - seekSnoutX);
          const turnCost = Math.abs(wrapAngle(toPelletAng - koi.angle)) * 22;
          const rockBlockedCost = isSegmentClearOfObstacles(koi.x, koi.y, p.x, p.y, 18) ? 0 : 95;
          const score = d + p.hunters * 110 + turnCost + rockBlockedCost;
          if (score < bestScore) {
            bestScore = score;
            targetPellet = p;
            pelletDist = d;
          }
        }
        if (targetPellet) {
          const angToP = Math.atan2(targetPellet.y - seekSnoutY, targetPellet.x - seekSnoutX);
          const errP = Math.abs(wrapAngle(angToP - koi.angle));
          // If the fish just overshot a close pellet, let it swim forward in a natural arc rather than spinning in place
          if (pelletDist < 42 && errP > 1.25) {
            koi.passThroughTimer = 0.42;
            targetPellet = null;
          } else {
            targetPellet.hunters++;
          }
        }
      }

      let targetSpeed = targetPellet
        ? koi.baseSpeed * (pelletDist < 48 ? 1.55 : 2.20)
        : koi.forageCooldown > 0
          ? koi.baseSpeed * 1.40
          : calmTargetSpeed;
      let isTurningEscape = false;
      let burstTurnBoost = targetPellet ? 1.65 : 1;
      let speedLerp = 1 - Math.exp(-(targetPellet ? 3.2 : 1.7) * dt);
      let escapeElapsed = 99;

      if (koi.burstTimer > 0) {
        koi.burstTimer = Math.max(0, koi.burstTimer - dt);
        const elapsed = koi.burstDuration - koi.burstTimer;
        escapeElapsed = elapsed;

        if (elapsed < 0.09) {
          // Phase 1: Instantaneous C-start snap turn & launch away from touch point
          isTurningEscape = true;
          const alignErr = Math.abs(wrapAngle(koi.escapeAngle - koi.angle));
          const alignScale = clamp(Math.cos(alignErr * 0.42), 0.55, 1.0);
          targetSpeed = koi.burstPeakSpeed * (0.68 + 0.32 * (elapsed / 0.09)) * alignScale;
          speedLerp = 1 - Math.exp(-30 * dt);
          burstTurnBoost = 11.0;
        } else if (elapsed < 0.38) {
          // Phase 2: Short, crisp high-speed dart away
          const p = (elapsed - 0.09) / 0.29;
          targetSpeed = koi.burstPeakSpeed * (1.0 - 0.28 * p);
          speedLerp = 1 - Math.exp(-18 * dt);
          burstTurnBoost = 2.4;
        } else {
          // Phase 3: Gradual coasting deceleration & settle back to calm swimming
          const p = (elapsed - 0.38) / Math.max(0.1, koi.burstDuration - 0.38); // 0 -> 1
          const decel = Math.pow(1 - p, 2.35);
          const settleFloor = koi.baseSpeed * 0.80;
          const dartTailSpeed = koi.burstPeakSpeed * 0.72;
          const settledSpeed = settleFloor + (dartTailSpeed - settleFloor) * decel;
          const calmBlend = smoothstep(0.75, 1.0, p);
          targetSpeed = settledSpeed + (calmTargetSpeed - settledSpeed) * calmBlend;
          speedLerp = 1 - Math.exp(-5.5 * dt);
          burstTurnBoost = 1.05;
        }
      }

      koi.currentSpeed = Math.max(
        koi.baseSpeed * 0.80,
        koi.currentSpeed + (targetSpeed - koi.currentSpeed) * speedLerp
      );

      const distToTarget = Math.hypot(koi.targetX - koi.x, koi.targetY - koi.y);
      if ((distToTarget < 42 && koi.burstTimer <= 0.7) || koi.targetTimer > 5.0) {
        pickNewTarget(koi);
      }

      // 2. Steer snout smoothly toward food pellet if active, else roaming target + natural weaving
      const desiredAngle = isTurningEscape
        ? koi.escapeAngle
        : targetPellet
          ? Math.atan2(targetPellet.y - seekSnoutY, targetPellet.x - seekSnoutX)
          : Math.atan2(koi.targetY - koi.y, koi.targetX - koi.x);
      const targetErr = wrapAngle(desiredAngle - koi.angle);
      const targetTurn = clamp(
        targetErr * (isTurningEscape ? 6.5 : targetPellet ? 2.25 : 1.28) * burstTurnBoost,
        isTurningEscape ? -22.0 : -4.2,
        isTurningEscape ? 22.0 : 4.2
      );

      const n1 = noise1D(koi.noiseTime * 0.36 + koi.seed);
      const n2 = noise1D(koi.noiseTime * 0.92 + koi.seed * 1.7 + 43.3);
      const wanderTurn =
        (n1 * 0.28 + n2 * 0.12) * (koi.burstTimer > 0 || targetPellet ? 0.16 : 1);

      // 3. Proactive soft return-to-pond steering (keeps koi smoothly curving away from borders)
      let centerPullTurn = 0;
      const beyondMargin = !isFullScreenMobile ? -56 : koi.burstTimer > 0 ? 6 : 26;
      const overLeft = Math.max(0, -beyondMargin - koi.x) / 46;
      const overRight = Math.max(0, koi.x - (pondW + beyondMargin)) / 46;
      const overTop = Math.max(0, -beyondMargin - koi.y) / 46;
      const overBottom = Math.max(0, koi.y - (pondH + beyondMargin)) / 46;
      const edgePressure = Math.max(overLeft, overRight, overTop, overBottom);
      if (edgePressure > 0) {
        const centerAngle = Math.atan2(pondH * 0.5 - koi.y, pondW * 0.5 - koi.x);
        const centerErr = wrapAngle(centerAngle - koi.angle);
        centerPullTurn = centerErr * clamp(edgePressure, 0, 2.8) * (koi.burstTimer > 0 ? 3.5 : 3.1);
        if (edgePressure > 0.38 && (koi.burstTimer <= 0.4 || escapeElapsed > 0.25)) {
          pickNewTarget(koi, centerAngle + (Math.random() - 0.5) * 0.65, koi.burstTimer > 0 ? 160 : 0, true);
        }
      }

      // 4. Committed tangential rock avoidance (checks snout + lookahead so fish bank cleanly around rocks)
      let obstacleTurn = 0;
      const snoutFwd = Math.max(24, (koi.w - koi.px) * 0.65);
      const sxPos = koi.x + Math.cos(koi.angle) * snoutFwd;
      const syPos = koi.y + Math.sin(koi.angle) * snoutFwd;
      const lookAhead = snoutFwd + 36 + koi.currentSpeed * 0.45;
      const lx = koi.x + Math.cos(koi.angle) * lookAhead;
      const ly = koi.y + Math.sin(koi.angle) * lookAhead;
      for (const obs of activeObstacles) {
        const dxC = koi.x - obs.x;
        const dyC = koi.y - obs.y;
        const dC = Math.hypot(dxC, dyC);

        const dxS = sxPos - obs.x;
        const dyS = syPos - obs.y;
        const dS = Math.hypot(dxS, dyS);

        const dxL = lx - obs.x;
        const dyL = ly - obs.y;
        const dL = Math.hypot(dxL, dyL);

        const safeR = obs.r + 42;
        const minD = Math.min(dC, dS, dL);
        if (minD < safeR && minD > 0.01) {
          let ux = dxL;
          let uy = dyL;
          if (dC <= dS && dC <= dL) {
            ux = dxC;
            uy = dyC;
          } else if (dS <= dL) {
            ux = dxS;
            uy = dyS;
          }
          const nx = ux / minD;
          const ny = uy / minD;
          const radialAngle = Math.atan2(ny, nx);

          // Lock slide direction while passing a rock so heading never oscillates left/right
          if (koi.rockSlideLock <= 0) {
            const tanPos = wrapAngle(radialAngle + Math.PI * 0.48);
            const tanNeg = wrapAngle(radialAngle - Math.PI * 0.48);
            koi.slideDir =
              Math.abs(wrapAngle(tanPos - koi.angle)) <= Math.abs(wrapAngle(tanNeg - koi.angle))
                ? 1
                : -1;
          }
          koi.rockSlideLock = 0.65;

          const slideAngle = wrapAngle(radialAngle + koi.slideDir * Math.PI * 0.48);
          const avoidErr = wrapAngle(slideAngle - koi.angle);
          const urgency = (safeR - minD) / safeR;
          const speedFactor = clamp(koi.currentSpeed / koi.baseSpeed, 1, 3.2);
          obstacleTurn += avoidErr * urgency * 5.8 * speedFactor;

          const burstPastSnap = koi.burstTimer <= 0 || koi.burstDuration - koi.burstTimer > 0.25;
          if (minD < obs.r + 32 && burstPastSnap && koi.targetTimer > 0.2) {
            pickNewTarget(koi, slideAngle);
          }
        }
      }

      // 5. Proactive predictive collision avoidance so fish pass cleanly around each other even during feeding
      let fishAvoidTurn = 0;
      const cosA = Math.cos(koi.angle);
      const sinA = Math.sin(koi.angle);
      const vxA = cosA * koi.currentSpeed;
      const vyA = sinA * koi.currentSpeed;

      for (let j = 0; j < kois.length; j++) {
        if (j === idx) continue;
        const other = kois[j];
        const dpX = koi.x - other.x;
        const dpY = koi.y - other.y;
        const distNow = Math.hypot(dpX, dpY);

        const vxB = Math.cos(other.angle) * other.currentSpeed;
        const vyB = Math.sin(other.angle) * other.currentSpeed;
        const dvX = vxA - vxB;
        const dvY = vyA - vyB;
        const dvSq = dvX * dvX + dvY * dvY;

        let tClosest = 0;
        if (dvSq > 1.0) {
          tClosest = clamp(-(dpX * dvX + dpY * dvY) / dvSq, 0, 1.8);
        }
        const predX = dpX + dvX * tClosest;
        const predY = dpY + dvY * tClosest;
        const distPred = Math.hypot(predX, predY);

        const avoidDist = koi.burstTimer > 0 || other.burstTimer > 0 ? 120 : 94;
        if (distNow < 118 || distPred < avoidDist) {
          const useX = distPred < distNow ? predX : dpX;
          const useY = distPred < distNow ? predY : dpY;
          const awayAngle = Math.atan2(useY, useX);
          let err = wrapAngle(awayAngle - koi.angle);
          // Consistent lane split when two fish meet head-on so they glide past without stalling
          if (Math.abs(err) > 2.35) {
            err = (koi.id < other.id ? 1 : -1) * 1.45;
          }
          const urgency = Math.max(
            clamp((118 - distNow) / 62, 0, 1.8),
            clamp((avoidDist - distPred) / 56, 0, 1.8)
          );
          const dodgeBoost = koi.burstTimer > 0 || other.burstTimer > 0 ? 3.4 : 2.6;
          const foodCrowdScale = targetPellet && distNow > 76 ? 0.65 : 0.92;
          fishAvoidTurn += err * urgency * dodgeBoost * foodCrowdScale;

          if (!targetPellet && distNow < 100 && koi.burstTimer <= 0 && koi.targetTimer > 0.6) {
            pickNewTarget(koi, awayAngle);
          }
        }
      }

      const dodgeCap = targetPellet ? 3.55 : Math.abs(fishAvoidTurn) > 1.1 ? 3.2 : 1.75;
      const maxTurn = isTurningEscape ? 22.0 : koi.burstTimer > 0 ? 5.8 : dodgeCap;
      const desiredTurnRate = clamp(
        targetTurn + wanderTurn + centerPullTurn + obstacleTurn + fishAvoidTurn,
        -maxTurn,
        maxTurn
      );
      const angInertia = isTurningEscape
        ? 1 - Math.exp(-38 * dt)
        : koi.burstTimer > 0
          ? 1 - Math.exp(-12 * dt)
          : targetPellet
            ? 1 - Math.exp(-7.2 * dt)
            : 1 - Math.exp(-4.6 * dt);
      koi.angVel += (desiredTurnRate - koi.angVel) * angInertia;
      koi.angle = wrapAngle(koi.angle + koi.angVel * dt);

      const targetTurnBend = clamp(koi.angVel * 9.5, -20, 20);
      koi.smoothTurnBend += (targetTurnBend - koi.smoothTurnBend) * (1 - Math.exp(-8.5 * dt));

      const nextX = koi.x + Math.cos(koi.angle) * koi.currentSpeed * dt;
      const nextY = koi.y + Math.sin(koi.angle) * koi.currentSpeed * dt;
      let hitWall = false;
      if (nextX <= minBoundX || nextX >= maxBoundX || nextY <= minBoundY || nextY >= maxBoundY) {
        hitWall = true;
      }
      koi.x = clamp(nextX, minBoundX, maxBoundX);
      koi.y = clamp(nextY, minBoundY, maxBoundY);

      if (hitWall) {
        const inwardAngle = Math.atan2(pondH * 0.5 - koi.y, pondW * 0.5 - koi.x);
        const errIn = wrapAngle(inwardAngle - koi.angle);
        koi.angVel += clamp(errIn * 4.5, -4.0, 4.0) * Math.min(1, dt * 8);
        koi.angle = wrapAngle(koi.angle + clamp(errIn, -0.45, 0.45) * Math.min(1, dt * 6));
        if (koi.targetTimer > 0.35) {
          pickNewTarget(koi, inwardAngle, 0, true);
        }
      }

      // Smooth dt-scaled soft separation (prevents body overlap without pinching fish backward into rocks/walls)
      const sepScale = Math.min(1, dt * 3.6);
      for (let j = 0; j < kois.length; j++) {
        if (j === idx) continue;
        const other = kois[j];
        const dx = koi.x - other.x;
        const dy = koi.y - other.y;
        const d = Math.hypot(dx, dy);
        const minSep = 54;
        if (d < minSep && d > 0.01) {
          const push = clamp((minSep - d) * 0.16 * sepScale * 14, 0, 1.45);
          koi.x = clamp(koi.x + (dx / d) * push, minBoundX, maxBoundX);
          koi.y = clamp(koi.y + (dy / d) * push, minBoundY, maxBoundY);
        }
      }

      // Smooth obstacle clearance (never snaps angle abruptly or pinches between boulder and pond wall)
      const pushSnoutFwd = Math.max(24, (koi.w - koi.px) * 0.65);
      for (const obs of activeObstacles) {
        const dx = koi.x - obs.x;
        const dy = koi.y - obs.y;
        const d = Math.hypot(dx, dy);
        const minR = obs.r + 12;
        if (d < minR && d > 0.01) {
          let nx = dx / d;
          let ny = dy / d;
          let candX = obs.x + nx * minR;
          let candY = obs.y + ny * minR;
          // If radial push hits a border wall, push radially toward pond interior instead of pinching!
          if (candX <= minBoundX + 12 || candX >= maxBoundX - 12 || candY <= minBoundY + 12 || candY >= maxBoundY - 12) {
            const toInAng = Math.atan2(pondH * 0.5 - obs.y, pondW * 0.5 - obs.x);
            nx = Math.cos(toInAng);
            ny = Math.sin(toInAng);
            candX = obs.x + nx * minR;
            candY = obs.y + ny * minR;
          }
          koi.x = clamp(candX, minBoundX, maxBoundX);
          koi.y = clamp(candY, minBoundY, maxBoundY);
          const tangent = wrapAngle(Math.atan2(ny, nx) + koi.slideDir * Math.PI * 0.5);
          const tanErr = wrapAngle(tangent - koi.angle);
          koi.angle = wrapAngle(koi.angle + tanErr * Math.min(0.45, dt * 8.5));
          koi.currentSpeed = Math.max(koi.currentSpeed, koi.baseSpeed * 1.0);
        } else {
          const psx = koi.x + Math.cos(koi.angle) * pushSnoutFwd;
          const psy = koi.y + Math.sin(koi.angle) * pushSnoutFwd;
          const sdx = psx - obs.x;
          const sdy = psy - obs.y;
          const sd = Math.hypot(sdx, sdy);
          const sMinR = obs.r + 8;
          if (sd < sMinR && sd > 0.01) {
            const nx = sdx / sd;
            const ny = sdy / sd;
            const pushOut = Math.min(2.2, sMinR - sd);
            koi.x = clamp(koi.x + nx * pushOut, minBoundX, maxBoundX);
            koi.y = clamp(koi.y + ny * pushOut, minBoundY, maxBoundY);
            const tangent = wrapAngle(Math.atan2(ny, nx) + koi.slideDir * Math.PI * 0.5);
            const tanErr = wrapAngle(tangent - koi.angle);
            koi.angle = wrapAngle(koi.angle + tanErr * Math.min(0.45, dt * 8.5));
            koi.currentSpeed = Math.max(koi.currentSpeed, koi.baseSpeed * 1.0);
          }
        }
      }

      // 6. Anti-stall watchdog: guarantee no koi can ever hang in a corner, rock pinch, or food deadlock
      koi.stallTimer += dt;
      if (koi.stallTimer >= 0.55) {
        const moved = Math.hypot(koi.x - koi.stallCheckX, koi.y - koi.stallCheckY);
        if (moved < koi.baseSpeed * 0.42) {
          const toCenter = Math.atan2(pondH * 0.5 - koi.y, pondW * 0.5 - koi.x);
          koi.slideDir *= -1;
          koi.forageCooldown = 1.65;
          koi.passThroughTimer = 0.4;
          koi.angVel = clamp(wrapAngle(toCenter - koi.angle) * 3.5, -3.5, 3.5);
          koi.angle = wrapAngle(koi.angle + wrapAngle(toCenter - koi.angle) * 0.35);
          koi.currentSpeed = Math.max(koi.currentSpeed, koi.baseSpeed * 1.35);
          pickNewTarget(koi, toCenter, 0, true);
        }
        koi.stallTimer = 0;
        koi.stallCheckX = koi.x;
        koi.stallCheckY = koi.y;
      }

      // Sync spine undulation & wing rowing proportionally to speed (anti-aliased cap at high burst speed)
      const activeSpeed = Math.max(4.5, koi.currentSpeed);
      const effSwimSpeed =
        activeSpeed <= 45 ? activeSpeed : 45 + Math.pow(activeSpeed - 45, 0.62) * 2.8;
      const phaseStep = effSwimSpeed * koi.swimRate * dt;
      koi.swimPhase += phaseStep;
      koi.finPhase += phaseStep * 0.92 + dt * 0.9;

      koi.wakeAccum += koi.currentSpeed * dt;
      const wakeStep = koi.burstTimer > 0 ? 4.5 : 5.8;
      if (koi.wakeAccum >= wakeStep) {
        koi.wakeAccum = Math.min(koi.wakeAccum - wakeStep, wakeStep);
        const tailDist = koi.px * 0.85;
        const tailSweep = Math.sin(koi.swimPhase - koi.waveNumber) * (koi.tailAmp * 0.65);
        const cosH = Math.cos(koi.angle);
        const sinH = Math.sin(koi.angle);
        const wx = koi.x - cosH * tailDist - sinH * tailSweep;
        const wy = koi.y - sinH * tailDist + cosH * tailSweep;
        const speedScale = clamp(koi.currentSpeed / 32, 0.7, 3.4);
        dropRipple(wx / SIM_SCALE, wy / SIM_SCALE, 2.7, 13.0 * speedScale);
      }
    }
  }

  function updateKoiMesh(koi) {
    const w = koi.w;
    const h = koi.h;
    // Scale tail flex naturally: relaxed gentle curve when coasting/settled, strong whip when darting
    const speedNorm = clamp(koi.currentSpeed / koi.baseSpeed, 0.35, 5.5);
    const ampScale =
      0.45 +
      0.42 * smoothstep(0.35, 1.5, speedNorm) +
      0.44 * smoothstep(1.5, 5.5, speedNorm);
    const amp = koi.tailAmp * ampScale;
    const turnBend = koi.smoothTurnBend;

    const rawY = koi.rawY;
    for (let c = 0; c <= MESH_COLS; c++) {
      const tu = c / MESH_COLS;
      const u = 1 - tu;
      const flex = u <= 0.06 ? 0 : Math.pow((u - 0.06) / 0.94, 1.25);
      const wave = Math.sin(koi.swimPhase - u * koi.waveNumber);
      rawY[c] = amp * flex * wave + turnBend * Math.pow(u, 1.3);
    }

    const pivotC = Math.round((koi.px / w) * MESH_COLS);
    const segLen = w / MESH_COLS;

    const localX = koi.localX;
    const localY = koi.localY;
    localX[pivotC] = 0;
    localY[pivotC] = 0;

    for (let c = pivotC + 1; c <= MESH_COLS; c++) {
      const dy = rawY[c] - rawY[c - 1];
      const dx = Math.sqrt(Math.max(1.0, segLen * segLen - dy * dy));
      localX[c] = localX[c - 1] + dx;
      localY[c] = localY[c - 1] + dy;
    }
    for (let c = pivotC - 1; c >= 0; c--) {
      const dy = rawY[c] - rawY[c + 1];
      const dx = Math.sqrt(Math.max(1.0, segLen * segLen - dy * dy));
      localX[c] = localX[c + 1] - dx;
      localY[c] = localY[c + 1] + dy;
    }

    const cosH = Math.cos(koi.angle);
    const sinH = Math.sin(koi.angle);
    for (let c = 0; c <= MESH_COLS; c++) {
      const lx = localX[c];
      const ly = localY[c];
      koi.spineX[c] = koi.x + lx * cosH - ly * sinH;
      koi.spineY[c] = koi.y + lx * sinH + ly * cosH;
    }

    for (let c = 0; c <= MESH_COLS; c++) {
      const c0 = Math.max(0, c - 1);
      const c1 = Math.min(MESH_COLS, c + 1);
      const tx = koi.spineX[c1] - koi.spineX[c0];
      const ty = koi.spineY[c1] - koi.spineY[c0];
      const len = Math.hypot(tx, ty) || 1;
      const ux = tx / len;
      const uy = ty / len;
      koi.spineTx[c] = ux;
      koi.spineTy[c] = uy;
      koi.spineNx[c] = -uy;
      koi.spineNy[c] = ux;
    }

    const pos = koi.mesh.positions;
    let ptr = 0;

    for (let r = 0; r <= MESH_ROWS; r++) {
      const tv = r / MESH_ROWS;
      const vSigned = (tv - 0.5) * 2;
      const vAbs = Math.abs(vSigned);
      const vSign = vSigned < 0 ? -1 : 1;
      const span = smoothstep(0.24, 0.88, vAbs);
      const latOffset = (tv - koi.py / h) * h;

      for (let c = 0; c <= MESH_COLS; c++) {
        const tu = c / MESH_COLS;
        const u = 1 - tu;

        const tx = koi.spineTx[c];
        const ty = koi.spineTy[c];
        const nx = koi.spineNx[c];
        const ny = koi.spineNy[c];

        const pecMask = smoothstep(0.14, 0.24, u) * (1 - smoothstep(0.46, 0.58, u));
        const pelvMask = smoothstep(0.50, 0.58, u) * (1 - smoothstep(0.68, 0.76, u));
        const wingMask = Math.min(1, pecMask + pelvMask * 0.75) * span;

        const finWave = Math.sin(koi.finPhase - span * 1.55 - u * 1.2);
        const finFlap = Math.cos(koi.finPhase - span * 1.75 - u * 1.2);

        const sweepAlongSpine = -wingMask * (4.2 + 5.8 * (0.5 + 0.5 * finWave));
        const wingBillow = vSign * wingMask * (3.6 * finFlap);

        const tailMask = smoothstep(0.68, 0.94, u) * smoothstep(0.12, 0.75, vAbs);
        const tailFlutter =
          tailMask * 4.4 * Math.sin(koi.swimPhase - u * koi.waveNumber - span * 0.95);

        const totalAlong = sweepAlongSpine;
        const totalNormal = latOffset + wingBillow + tailFlutter;

        pos[ptr] = koi.spineX[c] + tx * totalAlong + nx * totalNormal;
        pos[ptr + 1] = koi.spineY[c] + ty * totalAlong + ny * totalNormal;
        ptr += 2;
      }
    }

    gl.bindBuffer(gl.ARRAY_BUFFER, koi.mesh.posBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, pos);
  }

  function dropRipple(sx, sy, radius, strength) {
    const r = Math.ceil(radius);
    const rSq = radius * radius;
    const minX = Math.max(2, Math.floor(sx - r));
    const maxX = Math.min(simW - 3, Math.ceil(sx + r));
    const minY = Math.max(2, Math.floor(sy - r));
    const maxY = Math.min(simH - 3, Math.ceil(sy + r));

    for (let y = minY; y <= maxY; y++) {
      const dy = y - sy;
      const rowOffset = y * simW;
      for (let x = minX; x <= maxX; x++) {
        const idx = rowOffset + x;
        if (!waterMask[idx]) continue;
        const dx = x - sx;
        const dSq = dx * dx + dy * dy;
        if (dSq < rSq) {
          const falloff = 0.5 * (1 + Math.cos((Math.PI * Math.sqrt(dSq)) / radius));
          currH[idx] = clamp(currH[idx] - strength * falloff, -560, 560);
        }
      }
    }
    rippleDirty = true;
  }

  function dropClickSplash(sx, sy) {
    const outerR = 11;
    const rSqMax = outerR * outerR;
    const minX = Math.max(2, Math.floor(sx - outerR));
    const maxX = Math.min(simW - 3, Math.ceil(sx + outerR));
    const minY = Math.max(2, Math.floor(sy - outerR));
    const maxY = Math.min(simH - 3, Math.ceil(sy + outerR));

    for (let y = minY; y <= maxY; y++) {
      const dy = y - sy;
      const rowOffset = y * simW;
      for (let x = minX; x <= maxX; x++) {
        const idx = rowOffset + x;
        if (!waterMask[idx]) continue;
        const dx = x - sx;
        const dSq = dx * dx + dy * dy;
        if (dSq < rSqMax) {
          const d = Math.sqrt(dSq);
          const impulse =
            d < 5.5
              ? -460 * Math.cos((Math.PI * 0.5 * d) / 5.5)
              : 240 * Math.sin((Math.PI * (d - 5.5)) / (outerR - 5.5));
          currH[idx] = clamp(currH[idx] + impulse, -560, 560);
        }
      }
    }
    if (clickRings.length >= 6) clickRings.shift();
    clickRings.push({ sx, sy, age: 0, duration: 0.9, speed: 145 });
    rippleDirty = true;
  }

  function disturbLine(x0, y0, x1, y1, radius, strength) {
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.ceil(dist / 2.2));
    const perStepStrength = strength / (0.65 * steps + 0.35);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      dropRipple(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, radius, perStepStrength);
    }
  }

  function stepRipples() {
    for (let y = 1; y < simH - 1; y++) {
      const row = y * simW;
      for (let x = 1; x < simW - 1; x++) {
        const i = row + x;
        if (!waterMask[i]) {
          prevH[i] = 0;
          continue;
        }
        const cardinal = currH[i - 1] + currH[i + 1] + currH[i - simW] + currH[i + simW];
        const diagonal =
          currH[i - simW - 1] +
          currH[i - simW + 1] +
          currH[i + simW - 1] +
          currH[i + simW + 1];

        prevH[i] = (cardinal * 0.4 + diagonal * 0.1 - prevH[i]) * DAMPING;
      }
    }

    const tmp = prevH;
    prevH = currH;
    currH = tmp;
    rippleDirty = true;
  }

  function uploadRippleTexture() {
    for (let y = 1; y < simH - 1; y++) {
      const row = y * simW;
      for (let x = 1; x < simW - 1; x++) {
        const i = row + x;
        const p = i * 4;
        if (!waterMask[i]) {
          rippleTexBytes[p] = 128;
          rippleTexBytes[p + 1] = 128;
          rippleTexBytes[p + 2] = 0;
          rippleTexBytes[p + 3] = 255;
          continue;
        }
        const gx = currH[i - 1] - currH[i + 1];
        const gy = currH[i - simW] - currH[i + simW];
        rippleTexBytes[p] = clamp(128 + gx * 0.49, 0, 255) | 0;
        rippleTexBytes[p + 1] = clamp(128 + gy * 0.49, 0, 255) | 0;
        rippleTexBytes[p + 2] = 0;
        rippleTexBytes[p + 3] = 255;
      }
    }

    gl.bindTexture(gl.TEXTURE_2D, rippleTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, simW, simH, gl.RGBA, gl.UNSIGNED_BYTE, rippleTexBytes);
    rippleDirty = false;
  }

  function drawKoiMeshes(isShadow, offsetX = 0, offsetY = 0) {
    gl.useProgram(koiProgram);
    gl.uniform2f(koiU.pondSize, pondW, pondH);
    gl.uniform2f(koiU.offset, offsetX, offsetY);
    gl.uniform1f(koiU.isShadow, isShadow ? 1.0 : 0.0);
    gl.uniform1i(koiU.koiTex, 0);

    gl.activeTexture(gl.TEXTURE0);
    for (const koi of kois) {
      gl.bindTexture(gl.TEXTURE_2D, koi.tex);
      gl.bindVertexArray(koi.mesh.vao);
      gl.drawElements(gl.TRIANGLES, koi.mesh.indexCount, gl.UNSIGNED_SHORT, 0);
    }
    gl.bindVertexArray(null);
  }

  function renderWebGLScene() {
    if (!glInitialized || !ready) return;
    const normBgX = bgRect.x / pondW;
    const normBgY = bgRect.y / pondH;
    const normBgW = bgRect.w / pondW;
    const normBgH = bgRect.h / pondH;
    const fullScreenFlag = isFullScreenMobile ? 1.0 : 0.0;

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    // 1. Render skinned koi silhouettes into half-res shadowFBO & run 2-pass Gaussian blur
    gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFBO.fbo);
    gl.viewport(0, 0, shadowFBO.width, shadowFBO.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    drawKoiMeshes(true, 11, 15);

    gl.disable(gl.BLEND);
    gl.useProgram(blurProgram);
    gl.bindVertexArray(quadVAO);
    gl.uniform1i(blurU.tex, 0);

    gl.bindFramebuffer(gl.FRAMEBUFFER, blurFBO.fbo);
    gl.viewport(0, 0, blurFBO.width, blurFBO.height);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, shadowFBO.tex);
    gl.uniform2f(blurU.dir, 2.4 / pondW, 0.0);
    gl.uniform1f(blurU.alphaMult, 1.0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFBO.fbo);
    gl.bindTexture(gl.TEXTURE_2D, blurFBO.tex);
    gl.uniform2f(blurU.dir, 0.0, 2.4 / pondH);
    gl.uniform1f(blurU.alphaMult, 0.68);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // 2. Render pond floor + blurred shadows + opaque/feathered skinned koi into sceneFBO
    gl.bindFramebuffer(gl.FRAMEBUFFER, sceneFBO.fbo);
    gl.viewport(0, 0, sceneFBO.width, sceneFBO.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    const activeBgTex = isFullScreenMobile && bgMobileTex ? bgMobileTex : bgTex;

    gl.useProgram(bgProgram);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, activeBgTex);
    gl.uniform1i(bgU.bgTex, 0);
    gl.uniform4f(bgU.bgRect, normBgX, normBgY, normBgW, normBgH);
    gl.uniform2f(bgU.pondSize, pondW, pondH);
    gl.uniform1f(bgU.fullScreen, fullScreenFlag);
    gl.uniform1f(bgU.rotateBg, rotateBg90 ? 1.0 : 0.0);
    gl.bindVertexArray(quadVAO);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(blurProgram);
    gl.bindTexture(gl.TEXTURE_2D, shadowFBO.tex);
    gl.uniform2f(blurU.dir, 0.0, 0.0);
    gl.uniform1f(blurU.alphaMult, 1.0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    drawKoiMeshes(false);

    // 3. Composite full-viewport garden ground -> pond water -> foreground stones & wind-swaying plants
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.disable(gl.BLEND);
    gl.clearColor(0.08, 0.21, 0.11, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    const gardenLayout = {
      viewW,
      viewH,
      pondX: pondOffX,
      pondY: pondOffY,
      pondW,
      pondH,
      isMobile: isFullScreenMobile,
    };

    if (garden) {
      garden.renderGround(gardenLayout, simTime);
    }

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    gl.useProgram(waterProgram);
    gl.uniform4f(
      waterU.pondViewRect,
      pondOffX / viewW,
      pondOffY / viewH,
      pondW / viewW,
      pondH / viewH
    );
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, sceneFBO.tex);
    gl.uniform1i(waterU.sceneTex, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, activeBgTex);
    gl.uniform1i(waterU.bgTex, 1);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, rippleTex);
    gl.uniform1i(waterU.rippleTex, 2);

    gl.uniform2f(waterU.pondSize, pondW, pondH);
    gl.uniform2f(waterU.simSize, simW, simH);
    gl.uniform4f(waterU.bgRect, normBgX, normBgY, normBgW, normBgH);
    gl.uniform1f(waterU.fullScreen, fullScreenFlag);
    gl.uniform1f(waterU.time, simTime);

    ringData.fill(0);
    for (let i = 0; i < 6 && i < clickRings.length; i++) {
      const r = clickRings[i];
      ringData[i * 4] = r.sx;
      ringData[i * 4 + 1] = r.sy;
      ringData[i * 4 + 2] = r.age;
      ringData[i * 4 + 3] = r.duration;
    }
    gl.uniform4fv(waterU.clickRings, ringData);

    gl.bindVertexArray(quadVAO);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);

    // 4. Floating lily pads & blooming lotus flowers on the pond surface (between water & shoreline rim)
    if (lotusItems.length > 0 && lotusProgram) {
      gl.useProgram(lotusProgram);
      gl.uniform2f(lotusU.viewSize, viewW, viewH);
      gl.uniform4f(lotusU.pondRect, pondOffX, pondOffY, pondW, pondH);
      gl.uniform1f(lotusU.time, simTime);
      gl.uniform1i(lotusU.tex, 0);
      gl.bindVertexArray(quadVAO);
      gl.activeTexture(gl.TEXTURE0);

      // Draw lily pads (delicate surface wavelet ring + soft shadow + pad), then flowers on top
      for (const targetKind of ["pad", "flower"]) {
        const isFlower = targetKind === "flower";
        gl.uniform1f(lotusU.isFlower, isFlower ? 1.0 : 0.0);

        if (!isFlower) {
          gl.uniform1f(lotusU.isShadow, 1.0);
          gl.uniform1f(lotusU.shadowAlpha, 0.14);
          for (let i = 0; i < lotusItems.length; i++) {
            const item = lotusItems[i];
            if (item.kind !== "pad") continue;
            gl.bindTexture(gl.TEXTURE_2D, item.tex);
            gl.uniform2f(lotusU.center, pondOffX + item.x, pondOffY + item.y);
            gl.uniform2f(lotusU.size, item.w * 1.15, item.h * 1.15);
            gl.uniform1f(lotusU.angle, item.angle);
            gl.uniform1f(lotusU.seed, item.seed);
            gl.uniform1f(lotusU.hover, item.hoverAmt);
            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
          }
        }

        // Soft underwater shadow beneath each pad / flower
        gl.uniform1f(lotusU.isShadow, 1.0);
        gl.uniform1f(lotusU.shadowAlpha, isFlower ? 0.40 : 0.34);
        const sxOff = isFlower ? 5.5 : 4.0;
        const syOff = isFlower ? 7.5 : 5.5;
        for (let i = 0; i < lotusItems.length; i++) {
          const item = lotusItems[i];
          if (item.kind !== targetKind) continue;
          gl.bindTexture(gl.TEXTURE_2D, item.tex);
          gl.uniform2f(lotusU.center, pondOffX + item.x + sxOff, pondOffY + item.y + syOff);
          gl.uniform2f(lotusU.size, item.w * 1.03, item.h * 1.03);
          gl.uniform1f(lotusU.angle, item.angle);
          gl.uniform1f(lotusU.seed, item.seed);
          gl.uniform1f(lotusU.hover, item.hoverAmt);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        }

        // Textured lotus pad / blooming lotus flower
        gl.uniform1f(lotusU.isShadow, 0.0);
        gl.uniform1f(lotusU.shadowAlpha, 1.0);
        for (let i = 0; i < lotusItems.length; i++) {
          const item = lotusItems[i];
          if (item.kind !== targetKind) continue;
          gl.bindTexture(gl.TEXTURE_2D, item.tex);
          gl.uniform2f(lotusU.center, pondOffX + item.x, pondOffY + item.y);
          gl.uniform2f(lotusU.size, item.w, item.h);
          gl.uniform1f(lotusU.angle, item.angle);
          gl.uniform1f(lotusU.seed, item.seed);
          gl.uniform1f(lotusU.hover, item.hoverAmt);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        }
      }
      gl.bindVertexArray(null);
    }

    // 5. Falling & subtly sinking organic fish food granules
    if (pellets.length > 0 && pelletProgram) {
      gl.useProgram(pelletProgram);
      gl.uniform2f(pelletU.viewSize, viewW, viewH);
      gl.bindVertexArray(quadVAO);

      // Soft shadow (converges as airborne pellet hits water, widens softly as it sinks deeper)
      gl.uniform1f(pelletU.isShadow, 1.0);
      gl.uniform1f(pelletU.submerge, 0.0);
      gl.uniform3f(pelletU.color, 0, 0, 0);
      for (let i = 0; i < pellets.length; i++) {
        const p = pellets[i];
        const eatScale = p.eaten ? Math.max(0, 1 - p.eatAnim) : 1;
        const absZ = Math.abs(p.z);
        const wx = pondOffX + p.x + 2.0 + p.z * 0.20;
        const wy = pondOffY + p.y + 3.0 + p.z * 0.30;
        const rad = p.r * (1.05 + absZ * 0.008) * eatScale;
        const alpha = 0.28 * Math.exp(-absZ * 0.018) * eatScale;
        gl.uniform2f(pelletU.worldPos, wx, wy);
        gl.uniform1f(pelletU.radius, rad);
        gl.uniform1f(pelletU.alpha, alpha);
        gl.uniform1f(pelletU.seed, p.seed);
        gl.uniform1f(pelletU.rot, p.rot);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }

      // Organic matte food granules (elevated while falling, tinted & slightly recessed as they sink into water)
      gl.uniform1f(pelletU.isShadow, 0.0);
      for (let i = 0; i < pellets.length; i++) {
        const p = pellets[i];
        const eatScale = p.eaten ? Math.max(0, 1 - p.eatAnim) : 1;
        const depth = Math.max(0, -p.z);
        const bob = p.splashed ? Math.sin(p.bobPhase) * 0.45 : 0;
        const wx = pondOffX + p.x;
        const wy = pondOffY + p.y - p.z * 0.68 + bob;
        const scaleHeight = p.z > 0 ? 1 + p.z * 0.003 : Math.max(0.84, 1 - depth * 0.007);
        const rad = p.r * scaleHeight * eatScale;
        gl.uniform2f(pelletU.worldPos, wx, wy);
        gl.uniform1f(pelletU.radius, rad);
        gl.uniform3f(pelletU.color, p.color[0], p.color[1], p.color[2]);
        gl.uniform1f(pelletU.alpha, eatScale);
        gl.uniform1f(pelletU.seed, p.seed);
        gl.uniform1f(pelletU.rot, p.rot);
        gl.uniform1f(pelletU.submerge, p.splashed ? clamp(depth / 18 + 0.22, 0.22, 1.0) : 0.0);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      gl.bindVertexArray(null);
    }

    if (garden) {
      garden.renderForeground(gardenLayout, simTime, pointerWorld, pointerActive);
    }
  }

  function tick(now) {
    if (document.hidden) {
      lastTime = 0;
      requestAnimationFrame(tick);
      return;
    }
    if (!lastTime) lastTime = now;
    const rawDt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
    lastTime = now;

    simTime += rawDt;
    updatePellets(rawDt);
    updateLotus(rawDt);
    updateKois(rawDt);

    for (const koi of kois) {
      updateKoiMesh(koi);
    }

    for (let i = clickRings.length - 1; i >= 0; i--) {
      clickRings[i].age += rawDt;
      if (clickRings[i].age >= clickRings[i].duration) {
        clickRings.splice(i, 1);
      }
    }

    // Continuous gentle ambient water drops throughout the animation
    ambientTimer -= rawDt;
    if (ambientTimer <= 0) {
      const rx = 32 + Math.random() * (simW - 64);
      const ry = 28 + Math.random() * (simH - 56);
      dropRipple(rx, ry, 4.6 + Math.random() * 1.6, 185 + Math.random() * 90);
      ambientTimer = 0.8 + Math.random() * 1.0;
    }

    accumulator += rawDt;
    let steps = 0;
    while (accumulator >= FIXED_STEP && steps < 4) {
      stepRipples();
      accumulator -= FIXED_STEP;
      steps++;
    }
    // Snap 60Hz jitter cleanly so minor 1-2ms timing variance never alternates 0/2 steps
    if (steps === 0 && accumulator >= FIXED_STEP * 0.86) {
      stepRipples();
      accumulator = 0;
    }

    if (rippleDirty) {
      uploadRippleTexture();
    }
    renderWebGLScene();
    requestAnimationFrame(tick);
  }

  function clientToPond(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const wx = ((clientX - rect.left) / rect.width) * viewW;
    const wy = ((clientY - rect.top) / rect.height) * viewH;
    const px = wx - pondOffX;
    const py = wy - pondOffY;
    const inPond = isFullScreenMobile
      ? true
      : px >= 0 && px <= pondW && py >= 0 && py <= pondH;
    return {
      wx,
      wy,
      px,
      py,
      sx: px / SIM_SCALE,
      sy: py / SIM_SCALE,
      inPond,
    };
  }

  function pointToSegmentDist(px, py, ax, ay, bx, by) {
    const abx = bx - ax;
    const aby = by - ay;
    const lenSq = abx * abx + aby * aby;
    if (lenSq < 1e-4) return Math.hypot(px - ax, py - ay);
    const t = clamp(((px - ax) * abx + (py - ay) * aby) / lenSq, 0, 1);
    return Math.hypot(px - (ax + abx * t), py - (ay + aby * t));
  }

  function triggerKoiStartle(koi, px, py, strength = 1.0) {
    if (koi.scareCooldown > 0) return;
    const dx = koi.x - px;
    const dy = koi.y - py;
    const dist = Math.hypot(dx, dy);
    let escapeAngle =
      dist > 6
        ? Math.atan2(dy, dx) + (Math.random() - 0.5) * 0.28
        : koi.angle + (Math.random() < 0.5 ? 1.1 : -1.1);

    // If direct away-angle points straight out of a close border, blend slightly inward along the pond
    const lookX = koi.x + Math.cos(escapeAngle) * 185;
    const lookY = koi.y + Math.sin(escapeAngle) * 185;
    if (lookX < 10 || lookX > pondW - 10 || lookY < 10 || lookY > pondH - 10) {
      const toCenter = Math.atan2(pondH * 0.5 - koi.y, pondW * 0.5 - koi.x);
      const candA = wrapAngle(escapeAngle + 0.65);
      const candB = wrapAngle(escapeAngle - 0.65);
      const bestTurn =
        Math.abs(wrapAngle(candA - toCenter)) <= Math.abs(wrapAngle(candB - toCenter))
          ? candA
          : candB;
      escapeAngle = bestTurn;
    }

    // Choose a rock-clear escape heading near the chosen angle so fish dart into open water
    const clearDist = 140;
    const testX = koi.x + Math.cos(escapeAngle) * clearDist;
    const testY = koi.y + Math.sin(escapeAngle) * clearDist;
    if (!isSegmentClearOfObstacles(koi.x, koi.y, testX, testY, 26)) {
      const offsets = [0.45, -0.45, 0.85, -0.85, 1.25, -1.25, 1.65, -1.65];
      for (const off of offsets) {
        const cand = wrapAngle(escapeAngle + off);
        const cx = koi.x + Math.cos(cand) * clearDist;
        const cy = koi.y + Math.sin(cand) * clearDist;
        if (isSegmentClearOfObstacles(koi.x, koi.y, cx, cy, 24)) {
          escapeAngle = cand;
          break;
        }
      }
    }

    const snapErr = wrapAngle(escapeAngle - koi.angle);
    koi.escapeAngle = escapeAngle;
    koi.burstDuration = 1.75;
    koi.burstTimer = koi.burstDuration;
    koi.burstPeakSpeed = clamp(koi.baseSpeed * (8.2 + 2.6 * strength), 150, 195);
    koi.scareCooldown = 0.35;
    // Sudden immediate reflex kick on touch frame so reaction looks instant
    koi.angVel = clamp(snapErr * 16.0, -20.0, 20.0);
    koi.currentSpeed = Math.max(koi.currentSpeed, koi.burstPeakSpeed * 0.45);
    koi.swimPhase += snapErr >= 0 ? 1.1 : -1.1;
    pickNewTarget(koi, escapeAngle, 125);
  }

  // Click on a fish -> startles only that fish; touch/tap water near fish -> nearby fish dart away & settle
  function scatterKoisNear(px, py, isDragTouch = false) {
    let closestKoi = null;
    let closestDist = 1e9;
    const hits = [];

    for (const koi of kois) {
      const cosH = Math.cos(koi.angle);
      const sinH = Math.sin(koi.angle);
      const tailX = koi.x - cosH * (koi.px * 0.78);
      const tailY = koi.y - sinH * (koi.px * 0.78);
      const headX = koi.x + cosH * ((koi.w - koi.px) * 0.85);
      const headY = koi.y + sinH * ((koi.w - koi.px) * 0.85);

      const dBody = pointToSegmentDist(px, py, tailX, tailY, headX, headY);
      if (dBody < closestDist) {
        closestDist = dBody;
        closestKoi = koi;
      }
      hits.push({ koi, dBody });
    }

    if (isDragTouch) {
      for (const h of hits) {
        if (h.dBody < 105) {
          triggerKoiStartle(h.koi, px, py, 0.9);
        }
      }
      return;
    }

    // Direct click/tap on a fish: startle ONLY that clicked fish
    if (closestKoi && closestDist <= 38) {
      triggerKoiStartle(closestKoi, px, py, 1.0);
      return;
    }

    // Touching/tapping open water: startle nearby fish within splash radius so they dart away & settle
    for (const h of hits) {
      if (h.dBody <= 145) {
        const proximity = 1 - (h.dBody - 38) / 107;
        triggerKoiStartle(h.koi, px, py, clamp(0.68 + 0.35 * proximity, 0.68, 1.0));
      }
    }
  }

  function handlePointerDown(e) {
    const pos = clientToPond(e.clientX, e.clientY);
    if (!pos) return;
    pointerWorld.x = pos.wx;
    pointerWorld.y = pos.wy;
    pointerActive = true;
    if (canvas.setPointerCapture) {
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch (_err) {
        // Ignore capture errors on synthetic events
      }
    }
    activePointers.set(e.pointerId, pos);
    if (pos.inPond && !carryingFood) {
      dropClickSplash(pos.sx, pos.sy);
      for (let i = 0; i < lotusItems.length; i++) {
        const item = lotusItems[i];
        const dx = item.x - pos.px;
        const dy = item.y - pos.py;
        const d = Math.hypot(dx, dy);
        if (d < item.w * 0.85) {
          const push = (1 - d / (item.w * 0.85)) * 42;
          const nx = d > 1 ? dx / d : Math.cos(item.seed);
          const ny = d > 1 ? dy / d : Math.sin(item.seed);
          item.pushVx += nx * push;
          item.pushVy += ny * push;
          item.pushVRot += ((i % 2 === 0 ? 1 : -1) * push) * 0.025;
        }
      }
      scatterKoisNear(pos.px, pos.py);
    }
  }

  function handlePointerMove(e) {
    const pos = clientToPond(e.clientX, e.clientY);
    if (!pos) return;
    pointerWorld.x = pos.wx;
    pointerWorld.y = pos.wy;
    pointerActive = true;

    if (e.pointerType !== "mouse" && !activePointers.has(e.pointerId)) {
      return;
    }

    const prev = activePointers.get(e.pointerId);
    if (pos.inPond && !carryingFood) {
      if (prev && prev.inPond) {
        const dist = Math.hypot(pos.sx - prev.sx, pos.sy - prev.sy);
        if (dist > 0.25) {
          const isPressed = e.buttons > 0 || e.pointerType !== "mouse";
          const strength = clamp(36 + dist * 3.8, 42, 110) * (isPressed ? 1.15 : 0.78);
          const radius = isPressed ? 4.0 : 3.3;
          disturbLine(prev.sx, prev.sy, pos.sx, pos.sy, radius, strength);
          if (isPressed) {
            scatterKoisNear(pos.px, pos.py, true);
          }
        }
      } else {
        dropRipple(pos.sx, pos.sy, 3.3, 55);
      }
    }

    activePointers.set(e.pointerId, pos);
  }

  function handlePointerEnd(e) {
    activePointers.delete(e.pointerId);
    if (e.pointerType !== "mouse" && activePointers.size === 0) {
      pointerActive = false;
    }
  }

  function updateCanvasSize() {
    const mobile = window.innerWidth <= 768;
    const availW = window.innerWidth;
    const availH = window.innerHeight;
    if (!availW || !availH) return;

    const cssW = availW;
    const cssH = availH;

    if (mobile) {
      // Scale logical pond slightly tighter on mobile so fish & rocks look rich and prominent
      const targetLogicalW = availH > availW ? 344 : Math.round((344 * (availW / availH)) / 2) * 2;
      const targetLogicalH = Math.round((targetLogicalW * (availH / availW)) / 2) * 2;
      updateLayoutGeometry(
        Math.max(300, targetLogicalW),
        Math.max(300, targetLogicalH),
        true
      );
      viewW = pondW;
      viewH = pondH;
      pondOffX = 0;
      pondOffY = 0;
    } else {
      updateLayoutGeometry(BASE_POND_W, BASE_POND_H, false);
      const worldRatio = Math.max(
        BASE_POND_W / Math.max(1, cssW * 0.65),
        BASE_POND_H / Math.max(1, cssH * 0.78)
      );
      viewW = cssW * worldRatio;
      viewH = cssH * worldRatio;
      pondOffX = (viewW - BASE_POND_W) * 0.5;
      pondOffY = (viewH - BASE_POND_H) * 0.5;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, mobile ? 1.75 : 2);
    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);

    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
      if (ready) {
        renderWebGLScene();
      }
    }
  }

  function bindEvents() {
    canvas.addEventListener("pointerdown", handlePointerDown);
    canvas.addEventListener("pointermove", handlePointerMove);
    canvas.addEventListener("pointerup", handlePointerEnd);
    canvas.addEventListener("pointercancel", handlePointerEnd);
    canvas.addEventListener("pointerleave", (e) => {
      if (e.pointerType === "mouse") {
        activePointers.delete(e.pointerId);
        pointerActive = false;
      }
    });

    const resizeObserver = new ResizeObserver(updateCanvasSize);
    resizeObserver.observe(stage);
    window.addEventListener("resize", updateCanvasSize);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) {
        lastTime = 0;
        accumulator = 0;
        activePointers.clear();
        pointerActive = false;
      }
    });
    canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      glInitialized = false;
    });
    canvas.addEventListener("webglcontextrestored", async () => {
      initShaders();
      await Promise.all([
        initBackground(),
        initKois(),
        initLotus(),
        garden ? garden.reinitAfterContextLoss() : Promise.resolve(),
      ]);
      for (const koi of kois) {
        updateKoiMesh(koi);
      }
      updateLotus(0);
      uploadRippleTexture();
      lastTime = 0;
      accumulator = 0;
      renderWebGLScene();
    });
  }

  async function main() {
    initShaders();
    garden = window.createGardenRenderer ? window.createGardenRenderer(gl, quadVAO) : null;
    updateCanvasSize();
    bindEvents();

    await Promise.all([
      initBackground(),
      initKois(),
      initLotus(),
      garden ? garden.load() : Promise.resolve(),
    ]);
    for (const koi of kois) {
      updateKoiMesh(koi);
    }
    updateLotus(0);
    uploadRippleTexture();
    ready = true;
    renderWebGLScene();
    requestAnimationFrame(tick);
  }

  window.__KOI_POND__ = {
    isPointOverPond(clientX, clientY) {
      const pos = clientToPond(clientX, clientY);
      return Boolean(pos && pos.inPond);
    },
    dropFood(clientX, clientY, packetKey) {
      return spawnFoodPellets(clientX, clientY, packetKey);
    },
    setCarryingFood(active) {
      carryingFood = Boolean(active);
    },
    getPelletCount() {
      let c = 0;
      for (let i = 0; i < pellets.length; i++) {
        if (!pellets[i].eaten) c++;
      }
      return c;
    },
    getKoiMetrics() {
      return kois.map((k) => ({
        id: k.id,
        x: k.x,
        y: k.y,
        speed: k.currentSpeed,
        baseSpeed: k.baseSpeed,
        angle: k.angle,
      }));
    },
  };

  main().catch((err) => {
    console.error("Koi pond initialization failed:", err);
  });
})();
