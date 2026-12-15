(() => {
  "use strict";

  const GARDEN_ASSETS = {
    grassLawn: "assets/garden/grass-lawn.png",
    boulder1: "assets/garden/boulder-1.png",
    boulder2: "assets/garden/boulder-2.png",
    boulder3: "assets/garden/boulder-3.png",
    boulder4: "assets/garden/boulder-4.png",
    boulder5: "assets/garden/boulder-5.png",
    cobble: "assets/garden/cobble-cluster.png",
    pebble: "assets/garden/pebble-cluster.png",
    step1: "assets/garden/step-1.png",
    step2: "assets/garden/step-2.png",
    step3: "assets/garden/step-3.png",
    // Inner dense shrub base cores
    vine: "assets/garden/plant-vine.png",
    grass: "assets/garden/plant-grass.png",
    daisies: "assets/garden/plant-daisies.png",
    hosta: "assets/garden/plant-hosta.png",
    coleus: "assets/garden/plant-coleus.png",
    fern: "assets/garden/plant-fern.png",
    mossTuft: "assets/garden/plant-moss-tuft.png",
    // Individual articulated leaves, stems, fronds & blossoms (root pivoted at bottom-center u=0.5, v=1.0)
    partVine: "assets/garden/part-vine.png",
    partFern: "assets/garden/part-fern.png",
    partGrassBlade: "assets/garden/part-grass-blade.png",
    partDaisyLg: "assets/garden/part-daisy-lg.png",
    partDaisySm: "assets/garden/part-daisy-sm.png",
    partHostaLeaf: "assets/garden/part-hosta-leaf.png",
    partColeusSprig: "assets/garden/part-coleus-sprig.png",
    partShrubTwig: "assets/garden/part-shrub-twig.png",
    partLawnTuft: "assets/garden/part-lawn-tuft.png",
  };

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`Failed to load garden asset: ${src}`));
      img.src = src;
    });
  }

  function compileShader(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const info = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error(`Garden shader compile error: ${info}`);
    }
    return shader;
  }

  function createProgram(gl, vsSource, fsSource) {
    const vs = compileShader(gl, gl.VERTEX_SHADER, vsSource);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSource);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const info = gl.getProgramInfoLog(prog);
      gl.deleteProgram(prog);
      throw new Error(`Garden program link error: ${info}`);
    }
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return prog;
  }

  function createSpriteTexture(gl, img, repeat = false) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.generateMipmap(gl.TEXTURE_2D);
    return tex;
  }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Slow continuous diurnal sun angle & shadow projection across the day (Morning -> Midday -> Evening)
  function computeSunShadow(time) {
    const dayTheta = 0.45 + time * 0.024; // Ultra-slow serene daily arc starting in warm golden morning sun
    const sunAz = Math.cos(dayTheta);
    const sunHeight = 0.5 + 0.5 * Math.sin(dayTheta);
    return {
      x: 4.0 + sunAz * 7.5,
      y: 4.5 + (1.0 - sunHeight) * 6.0,
    };
  }

  // Shared GLSL sunlit garden patches & gradual morning-to-evening lighting cycle
  const CANOPY_LIGHT_GLSL = `
    float hash21(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }

    float gNoise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      float a = hash21(i);
      float b = hash21(i + vec2(1.0, 0.0));
      float c = hash21(i + vec2(0.0, 1.0));
      float d = hash21(i + vec2(1.0, 1.0));
      return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
    }

    float canopyFbm(vec2 p) {
      float v = 0.0;
      v += 0.55 * gNoise(p);
      v += 0.30 * gNoise(p * 2.07 + vec2(11.3, 5.7));
      v += 0.15 * gNoise(p * 4.19 + vec2(27.1, 19.4));
      return v;
    }

    // Soft natural dappled sunlight patches filtering through tree leaves, shifting very slowly across the day
    vec4 canopyLightData(vec2 worldPos, vec4 pondRect, float t) {
      vec2 center = pondRect.xy + pondRect.zw * 0.5;
      vec2 rel = (worldPos - center) / max(pondRect.zw, vec2(1.0));

      // Extremely slow sun traversal across the day (~4 min full calm loop, starting in golden sun)
      float dayTheta = 0.45 + t * 0.024;
      vec2 sunShift = vec2(cos(dayTheta) * 115.0, sin(dayTheta) * 52.0);
      vec2 branchDrift = vec2(t * 2.8, t * 1.5);

      // Angled sunlit clearing corridors + soft canopy penumbra (avoids round spotlights)
      vec2 skew = vec2(rel.x * 0.85 + rel.y * 0.42, rel.y * 0.90 - rel.x * 0.25);
      float beamNoise = gNoise(skew * 1.35 + vec2(cos(dayTheta) * 0.42, sin(dayTheta) * 0.28) + 2.3);
      float broadClearing = smoothstep(0.26, 0.68, beamNoise);

      // Organic overlapping tree-leaf gap dapple (vivid sunlit patches on grass, boulders, stepping stones & leaves)
      vec2 pCanopy = (worldPos - sunShift) * 0.0115 + branchDrift * 0.012;
      float warpX = gNoise(pCanopy * 0.65 + 7.1) - 0.5;
      float warpY = gNoise(pCanopy * 0.65 + 23.4) - 0.5;
      float gapRaw = canopyFbm(pCanopy + vec2(warpX, warpY) * 0.95);
      float dappleSpecks = smoothstep(0.40, 0.68, gapRaw);

      // Soft warm glow halo around sunlit patches (natural atmospheric light bleed)
      float softGlow = smoothstep(0.24, 0.60, gapRaw);

      float sunAmount = clamp(
        broadClearing * 0.42 + dappleSpecks * 0.76 * (0.46 + 0.54 * broadClearing) + softGlow * 0.16,
        0.0,
        1.0
      );

      // Smooth Morning -> Midday -> Golden Afternoon atmospheric color temperature cycle
      float wMorn = pow(0.5 + 0.5 * cos(dayTheta), 1.6);
      float wNoon = pow(0.5 + 0.5 * cos(dayTheta - 2.094395), 1.6);
      float wEve  = pow(0.5 + 0.5 * cos(dayTheta - 4.188790), 1.6);
      float wSum  = max(0.001, wMorn + wNoon + wEve);
      wMorn /= wSum;
      wNoon /= wSum;
      wEve  /= wSum;

      vec3 shadeMorn = vec3(0.62, 0.70, 0.66);
      vec3 shadeNoon = vec3(0.65, 0.72, 0.64);
      vec3 shadeEve  = vec3(0.58, 0.63, 0.62);
      vec3 shadeCol  = shadeMorn * wMorn + shadeNoon * wNoon + shadeEve * wEve;

      // Balanced warm-neutral natural daylight (avoids harsh yellow oversaturation)
      vec3 sunMorn = vec3(1.34, 1.32, 1.10);
      vec3 sunNoon = vec3(1.30, 1.33, 1.16);
      vec3 sunEve  = vec3(1.38, 1.22, 0.95);
      vec3 sunCol  = sunMorn * wMorn + sunNoon * wNoon + sunEve * wEve;

      float vignette = 1.0 - 0.09 * smoothstep(0.76, 1.44, length(rel));
      return vec4(mix(shadeCol, sunCol, sunAmount) * vignette, sunAmount * vignette);
    }

    vec3 canopyLight(vec2 worldPos, vec4 pondRect, float t) {
      return canopyLightData(worldPos, pondRect, t).rgb;
    }

    // Subtle natural daylight lift + soft-knee rolloff so shaded greens stay rich without neon-yellow highlights
    vec3 applyGardenSun(vec3 baseRgb, vec2 worldPos, vec4 pondRect, float t) {
      vec4 sun = canopyLightData(worldPos, pondRect, t);
      float lum = dot(baseRgb, vec3(0.299, 0.587, 0.114));
      float sunSpot = smoothstep(0.24, 0.92, sun.a);
      vec3 warmLift = vec3(0.085, 0.082, 0.052) * (0.70 + 0.30 * sun.rgb) * (sunSpot * sunSpot) * clamp(1.0 - lum * 0.90, 0.08, 1.0);
      vec3 col = baseRgb * sun.rgb + warmLift;
      col = col / (1.0 + max(vec3(0.0), col - 0.86) * 0.50);
      return clamp(col, 0.0, 1.0);
    }
  `;

  window.createGardenRenderer = function createGardenRenderer(gl, quadVAO) {
    const FOLIAGE_GRID = 8;
    const SPRIG_SEGS = 10;

    let ready = false;
    const textures = {};

    let lawnProg = null;
    let lawnU = null;

    let spriteProg = null;
    let spriteU = null;
    let spriteQuadVAO = null;

    let bladeProg = null;
    let bladeU = null;
    let bladeVAO = null;
    let bladeVBO = null;
    let bladeIndexCount = 0;

    let foliageProg = null;
    let foliageU = null;
    let foliageVAO = null;
    let foliageIndexCount = 0;

    let sprigProg = null;
    let sprigU = null;
    let sprigVAO = null;
    let sprigIndexCount = 0;

    let layoutKey = "";
    let steppingStones = [];
    let borderStones = [];
    let plantCores = [];
    let sprigs = [];
    let currentLayout = {
      viewW: 1000,
      viewH: 625,
      pondX: 180,
      pondY: 62.5,
      pondW: 640,
      pondH: 500,
      isMobile: false,
    };

    function initShaders() {
      const fullscreenVS = `#version 300 es
        layout(location = 0) in vec2 a_pos;
        out vec2 v_uv;
        void main() {
          v_uv = a_pos * 0.5 + 0.5;
          gl_Position = vec4(a_pos, 0.0, 1.0);
        }
      `;

      const lawnFS = `#version 300 es
        precision highp float;
        in vec2 v_uv;
        uniform sampler2D u_grassTex;
        uniform vec2 u_viewSize;
        uniform vec4 u_pondRect;
        uniform float u_time;
        out vec4 outColor;

        ${CANOPY_LIGHT_GLSL}

        void main() {
          vec2 worldPos = vec2(v_uv.x, 1.0 - v_uv.y) * u_viewSize;

          // Rock-solid ground turf texture (zero water distortion on soil/grass)
          vec2 tileUv = worldPos / 215.0;
          vec3 turf = texture(u_grassTex, tileUv).rgb;

          float macroVar = gNoise(worldPos * 0.0075 + 4.2);
          turf *= mix(0.84, 1.14, macroVar);
          turf = mix(turf, turf * vec3(0.92, 1.04, 0.84), gNoise(worldPos * 0.019 + 19.1) * 0.35);

          vec2 pRel = (worldPos - u_pondRect.xy) / u_pondRect.zw;
          vec2 pBox = max(abs(pRel - 0.5) - 0.45, 0.0) * u_pondRect.zw;
          float rimDist = length(pBox);
          float rimAO = mix(0.68, 1.0, smoothstep(0.0, 38.0, rimDist));

          vec3 lit = applyGardenSun(turf, worldPos, u_pondRect, u_time) * rimAO;
          outColor = vec4(clamp(lit, 0.0, 1.0), 1.0);
        }
      `;

      const spriteVS = `#version 300 es
        layout(location = 0) in vec2 a_localUv;
        uniform vec2 u_viewSize;
        uniform vec2 u_center;
        uniform vec2 u_size;
        uniform float u_angle;
        uniform vec2 u_shadowOffset;
        out vec2 v_uv;
        out vec2 v_worldPos;
        void main() {
          v_uv = a_localUv;
          vec2 local = (a_localUv - 0.5) * u_size;
          float c = cos(u_angle);
          float s = sin(u_angle);
          vec2 worldPos = u_center + vec2(local.x * c - local.y * s, local.x * s + local.y * c) + u_shadowOffset;
          v_worldPos = worldPos;
          vec2 ndc = (worldPos / u_viewSize) * 2.0 - 1.0;
          gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
        }
      `;

      const spriteFS = `#version 300 es
        precision highp float;
        in vec2 v_uv;
        in vec2 v_worldPos;
        uniform sampler2D u_tex;
        uniform vec4 u_pondRect;
        uniform float u_time;
        uniform float u_isShadow;
        uniform float u_shadowAlpha;
        uniform vec3 u_tint;
        out vec4 outColor;

        ${CANOPY_LIGHT_GLSL}

        void main() {
          vec4 c = texture(u_tex, v_uv);
          if (c.a <= 0.006) discard;
          if (u_isShadow > 0.5) {
            float a = c.a * u_shadowAlpha;
            outColor = vec4(vec3(0.02, 0.055, 0.025) * a, a);
            return;
          }
          vec3 baseCol = c.rgb * u_tint;
          vec3 litCol = applyGardenSun(baseCol, v_worldPos, u_pondRect, u_time);
          vec3 col = clamp(mix(baseCol, litCol, 0.90), 0.0, 1.0);
          outColor = vec4(col * c.a, c.a);
        }
      `;

      // Calm, peaceful wind-rustling meadow grass blades
      const bladeVS = `#version 300 es
        layout(location = 0) in vec2 a_basePos;
        layout(location = 1) in vec2 a_tipVec;
        layout(location = 2) in vec3 a_meta; // x = tFrac (0..1), y = phase, z = widthPx
        layout(location = 3) in float a_side;

        uniform vec2 u_viewSize;
        uniform float u_time;
        uniform vec2 u_pointerWorld;
        uniform float u_pointerActive;

        out float v_tFrac;
        out float v_phase;
        out vec2 v_worldPos;

        void main() {
          float tFrac = a_meta.x;
          float phase = a_meta.y;
          float halfW = a_meta.z * (1.0 - tFrac * 0.88);

          // Gentle unhurried breeze drifting smoothly across individual blades
          vec2 windDir = vec2(0.89, -0.45);
          float gustProj = dot(a_basePos, windDir) * 0.0075 - u_time * 0.72;
          float mainBreeze = 0.5 + 0.5 * sin(gustProj);
          float gentleWave = sin(gustProj * 1.4 + phase * 0.35) * 0.45;
          float softTip = sin(u_time * 1.45 + phase) * 0.25;

          float bend = tFrac * tFrac;
          vec2 windOffset = (windDir * (mainBreeze * 2.6 + gentleWave * 1.1) + vec2(-windDir.y, windDir.x) * softTip) * bend;

          if (u_pointerActive > 0.5) {
            vec2 away = a_basePos - u_pointerWorld;
            float d = length(away);
            if (d < 42.0 && d > 0.5) {
              float push = pow(1.0 - d / 42.0, 1.8) * 5.0 * bend;
              windOffset += (away / d) * push;
            }
          }

          vec2 spinePos = a_basePos + a_tipVec * tFrac + windOffset;
          vec2 dir = normalize(a_tipVec + windOffset * 0.35 + vec2(0.001));
          vec2 perp = vec2(-dir.y, dir.x);
          vec2 worldPos = spinePos + perp * (halfW * a_side);

          v_tFrac = tFrac;
          v_phase = phase;
          v_worldPos = worldPos;

          vec2 ndc = (worldPos / u_viewSize) * 2.0 - 1.0;
          gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
        }
      `;

      const bladeFS = `#version 300 es
        precision highp float;
        in float v_tFrac;
        in float v_phase;
        in vec2 v_worldPos;
        uniform vec4 u_pondRect;
        uniform float u_time;
        out vec4 outColor;

        ${CANOPY_LIGHT_GLSL}

        void main() {
          float tintShift = fract(v_phase * 0.371);
          vec3 rootCol = vec3(0.09, 0.20, 0.06);
          vec3 tipCol = mix(vec3(0.32, 0.52, 0.14), vec3(0.46, 0.63, 0.19), tintShift);
          vec3 col = mix(rootCol, tipCol, smoothstep(0.05, 0.95, v_tFrac));
          col = applyGardenSun(col, v_worldPos, u_pondRect, u_time);
          float alpha = mix(0.92, 0.72, v_tFrac * v_tFrac);
          outColor = vec4(col * alpha, alpha);
        }
      `;

      // Inner dense shrub mound core (very faint grounded breathing underneath articulated leaves)
      const foliageVS = `#version 300 es
        layout(location = 0) in vec2 a_gridUv;
        uniform vec2 u_viewSize;
        uniform vec2 u_center;
        uniform vec2 u_size;
        uniform float u_angle;
        uniform vec2 u_rootUv;
        uniform float u_seed;
        uniform float u_swayAmp;
        uniform float u_time;
        uniform vec2 u_shadowOffset;

        out vec2 v_uv;
        out vec2 v_worldPos;

        void main() {
          v_uv = a_gridUv;
          vec2 local = (a_gridUv - 0.5) * u_size;
          float c = cos(u_angle);
          float s = sin(u_angle);
          vec2 baseWorld = u_center + vec2(local.x * c - local.y * s, local.x * s + local.y * c);

          float dist = length(a_gridUv - u_rootUv);
          float w = pow(clamp(dist * 1.3, 0.0, 1.0), 1.4);
          vec2 windDir = vec2(0.89, -0.45);
          float breath = 0.5 + 0.5 * sin(dot(u_center, windDir) * 0.006 - u_time * 0.65 + u_seed);
          vec2 disp = windDir * (breath * u_swayAmp * w);

          vec2 worldPos = baseWorld + disp + u_shadowOffset;
          v_worldPos = worldPos;
          vec2 ndc = (worldPos / u_viewSize) * 2.0 - 1.0;
          gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
        }
      `;

      const foliageFS = `#version 300 es
        precision highp float;
        in vec2 v_uv;
        in vec2 v_worldPos;
        uniform sampler2D u_tex;
        uniform vec4 u_pondRect;
        uniform float u_time;
        uniform float u_isShadow;
        uniform float u_shadowAlpha;
        out vec4 outColor;

        ${CANOPY_LIGHT_GLSL}

        void main() {
          vec4 c = texture(u_tex, v_uv);
          if (c.a <= 0.008) discard;
          if (u_isShadow > 0.5) {
            float a = c.a * u_shadowAlpha;
            outColor = vec4(vec3(0.015, 0.05, 0.02) * a, a);
            return;
          }
          vec3 baseCol = c.rgb * 0.90;
          vec3 litCol = applyGardenSun(baseCol, v_worldPos, u_pondRect, u_time);
          // Deep shaded core foliage so upper individual leaves stand out naturally
          vec3 col = clamp(mix(baseCol, litCol, 0.86), 0.0, 1.0);
          outColor = vec4(col * c.a, c.a);
        }
      `;

      // Individual articulated leaf, stem, fern frond & flower sprig shader (root pivoted at uv = (0.5, 1.0))
      const sprigVS = `#version 300 es
        layout(location = 0) in vec2 a_uv; // x in [0..1], y in [0..1] (y=1 at anchored stem root, y=0 at tip)

        uniform vec2 u_viewSize;
        uniform vec2 u_rootPos;
        uniform vec2 u_size;
        uniform float u_baseAngle; // 0 points straight up in world space (rotate clockwise)
        uniform float u_phase;
        uniform float u_freq;
        uniform float u_amp;
        uniform float u_bendCurve;
        uniform float u_time;
        uniform vec2 u_shadowOffset;
        uniform vec2 u_pointerWorld;
        uniform float u_pointerActive;

        out vec2 v_uv;
        out vec2 v_worldPos;

        void main() {
          v_uv = a_uv;
          float h = 1.0 - a_uv.y; // 0 at stem base, 1 at leaf/petal tip
          float xLocal = (a_uv.x - 0.5) * u_size.x;
          float yLocal = -h * u_size.y; // upward along local -Y axis

          // Gentle traveling breeze wave across garden + each leaf's own independent calm harmonic sway
          vec2 windDir = vec2(0.89, -0.45);
          float envGust = sin(dot(u_rootPos, windDir) * 0.0062 - u_time * 0.68);
          float ownSway = sin(u_time * u_freq + u_phase) * 0.65
                        + sin(u_time * (u_freq * 1.58) + u_phase * 2.13) * 0.35;
          float flutter = sin(u_time * (u_freq * 2.45) + u_phase * 1.7 + h * 1.2) * 0.18;

          float swayForce = envGust * 0.42 + ownSway * 0.75 + flutter * smoothstep(0.35, 1.0, h);

          // Cantilever angle rotation at stem base + smooth stem bend along h^1.65 (zero jelly stretching!)
          float stemRock = swayForce * u_amp * 0.022;
          float bendPx = swayForce * u_amp * pow(h, 1.65) + u_bendCurve * pow(h, 1.5);

          // Pointer gentle calm brush if hovered right over an individual sprig
          float brushPush = 0.0;
          if (u_pointerActive > 0.5) {
            vec2 tipApprox = u_rootPos + vec2(sin(u_baseAngle), -cos(u_baseAngle)) * (u_size.y * 0.65);
            vec2 diff = tipApprox - u_pointerWorld;
            float pd = length(diff);
            if (pd < 55.0 && pd > 1.0) {
              vec2 leafTan = vec2(cos(u_baseAngle), sin(u_baseAngle));
              brushPush = dot(diff / pd, leafTan) * pow(1.0 - pd / 55.0, 1.6) * 5.5 * h;
            }
          }

          float totalAngle = u_baseAngle + stemRock;
          float ca = cos(totalAngle);
          float sa = sin(totalAngle);

          // Bend sideways along local X and slightly foreshorten Y as tip leans
          float bx = xLocal + bendPx + brushPush;
          float by = yLocal + abs(bendPx) * 0.09;

          vec2 worldPos = u_rootPos + vec2(bx * ca - by * sa, bx * sa + by * ca) + u_shadowOffset * (0.25 + 0.75 * h);
          v_worldPos = worldPos;

          vec2 ndc = (worldPos / u_viewSize) * 2.0 - 1.0;
          gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
        }
      `;

      const sprigFS = `#version 300 es
        precision highp float;
        in vec2 v_uv;
        in vec2 v_worldPos;
        uniform sampler2D u_tex;
        uniform vec4 u_pondRect;
        uniform float u_time;
        uniform float u_isShadow;
        uniform float u_shadowAlpha;
        uniform float u_tintBright;
        out vec4 outColor;

        ${CANOPY_LIGHT_GLSL}

        void main() {
          vec4 c = texture(u_tex, v_uv);
          if (c.a <= 0.008) discard;
          if (u_isShadow > 0.5) {
            float a = c.a * u_shadowAlpha;
            outColor = vec4(vec3(0.015, 0.05, 0.02) * a, a);
            return;
          }
          vec3 baseCol = c.rgb * u_tintBright;
          vec3 litCol = applyGardenSun(baseCol, v_worldPos, u_pondRect, u_time);
          vec3 col = clamp(mix(baseCol, litCol, 0.92), 0.0, 1.0);
          outColor = vec4(col * c.a, c.a);
        }
      `;

      lawnProg = createProgram(gl, fullscreenVS, lawnFS);
      lawnU = {
        grassTex: gl.getUniformLocation(lawnProg, "u_grassTex"),
        viewSize: gl.getUniformLocation(lawnProg, "u_viewSize"),
        pondRect: gl.getUniformLocation(lawnProg, "u_pondRect"),
        time: gl.getUniformLocation(lawnProg, "u_time"),
      };

      spriteProg = createProgram(gl, spriteVS, spriteFS);
      spriteU = {
        viewSize: gl.getUniformLocation(spriteProg, "u_viewSize"),
        center: gl.getUniformLocation(spriteProg, "u_center"),
        size: gl.getUniformLocation(spriteProg, "u_size"),
        angle: gl.getUniformLocation(spriteProg, "u_angle"),
        shadowOffset: gl.getUniformLocation(spriteProg, "u_shadowOffset"),
        tex: gl.getUniformLocation(spriteProg, "u_tex"),
        pondRect: gl.getUniformLocation(spriteProg, "u_pondRect"),
        time: gl.getUniformLocation(spriteProg, "u_time"),
        isShadow: gl.getUniformLocation(spriteProg, "u_isShadow"),
        shadowAlpha: gl.getUniformLocation(spriteProg, "u_shadowAlpha"),
        tint: gl.getUniformLocation(spriteProg, "u_tint"),
      };

      bladeProg = createProgram(gl, bladeVS, bladeFS);
      bladeU = {
        viewSize: gl.getUniformLocation(bladeProg, "u_viewSize"),
        time: gl.getUniformLocation(bladeProg, "u_time"),
        pointerWorld: gl.getUniformLocation(bladeProg, "u_pointerWorld"),
        pointerActive: gl.getUniformLocation(bladeProg, "u_pointerActive"),
        pondRect: gl.getUniformLocation(bladeProg, "u_pondRect"),
      };

      foliageProg = createProgram(gl, foliageVS, foliageFS);
      foliageU = {
        viewSize: gl.getUniformLocation(foliageProg, "u_viewSize"),
        center: gl.getUniformLocation(foliageProg, "u_center"),
        size: gl.getUniformLocation(foliageProg, "u_size"),
        angle: gl.getUniformLocation(foliageProg, "u_angle"),
        rootUv: gl.getUniformLocation(foliageProg, "u_rootUv"),
        seed: gl.getUniformLocation(foliageProg, "u_seed"),
        swayAmp: gl.getUniformLocation(foliageProg, "u_swayAmp"),
        time: gl.getUniformLocation(foliageProg, "u_time"),
        shadowOffset: gl.getUniformLocation(foliageProg, "u_shadowOffset"),
        tex: gl.getUniformLocation(foliageProg, "u_tex"),
        pondRect: gl.getUniformLocation(foliageProg, "u_pondRect"),
        isShadow: gl.getUniformLocation(foliageProg, "u_isShadow"),
        shadowAlpha: gl.getUniformLocation(foliageProg, "u_shadowAlpha"),
      };

      sprigProg = createProgram(gl, sprigVS, sprigFS);
      sprigU = {
        viewSize: gl.getUniformLocation(sprigProg, "u_viewSize"),
        rootPos: gl.getUniformLocation(sprigProg, "u_rootPos"),
        size: gl.getUniformLocation(sprigProg, "u_size"),
        baseAngle: gl.getUniformLocation(sprigProg, "u_baseAngle"),
        phase: gl.getUniformLocation(sprigProg, "u_phase"),
        freq: gl.getUniformLocation(sprigProg, "u_freq"),
        amp: gl.getUniformLocation(sprigProg, "u_amp"),
        bendCurve: gl.getUniformLocation(sprigProg, "u_bendCurve"),
        time: gl.getUniformLocation(sprigProg, "u_time"),
        shadowOffset: gl.getUniformLocation(sprigProg, "u_shadowOffset"),
        pointerWorld: gl.getUniformLocation(sprigProg, "u_pointerWorld"),
        pointerActive: gl.getUniformLocation(sprigProg, "u_pointerActive"),
        tex: gl.getUniformLocation(sprigProg, "u_tex"),
        pondRect: gl.getUniformLocation(sprigProg, "u_pondRect"),
        isShadow: gl.getUniformLocation(sprigProg, "u_isShadow"),
        shadowAlpha: gl.getUniformLocation(sprigProg, "u_shadowAlpha"),
        tintBright: gl.getUniformLocation(sprigProg, "u_tintBright"),
      };

      // Unit [0..1] quad VAO for oriented stones & stepping stones
      spriteQuadVAO = gl.createVertexArray();
      gl.bindVertexArray(spriteQuadVAO);
      const sBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, sBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);

      // Shrub base core grid VAO
      const uvs = [];
      const indices = [];
      const stride = FOLIAGE_GRID + 1;
      for (let r = 0; r <= FOLIAGE_GRID; r++) {
        for (let c = 0; c <= FOLIAGE_GRID; c++) {
          uvs.push(c / FOLIAGE_GRID, r / FOLIAGE_GRID);
        }
      }
      for (let r = 0; r < FOLIAGE_GRID; r++) {
        for (let c = 0; c < FOLIAGE_GRID; c++) {
          const i00 = r * stride + c;
          const i10 = i00 + 1;
          const i01 = i00 + stride;
          const i11 = i01 + 1;
          indices.push(i00, i01, i10, i10, i01, i11);
        }
      }
      foliageVAO = gl.createVertexArray();
      gl.bindVertexArray(foliageVAO);
      const fUvBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, fUvBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(uvs), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      const fIdxBuf = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, fIdxBuf);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      foliageIndexCount = indices.length;

      // Articulated 2x10 cantilever sprig VAO for individual leaves, tendrils, fronds & blossoms
      const sUvs = [];
      const sIndices = [];
      const SCOLS = 2;
      const sStride = SCOLS + 1;
      for (let r = 0; r <= SPRIG_SEGS; r++) {
        for (let c = 0; c <= SCOLS; c++) {
          sUvs.push(c / SCOLS, r / SPRIG_SEGS);
        }
      }
      for (let r = 0; r < SPRIG_SEGS; r++) {
        for (let c = 0; c < SCOLS; c++) {
          const i00 = r * sStride + c;
          const i10 = i00 + 1;
          const i01 = i00 + sStride;
          const i11 = i01 + 1;
          sIndices.push(i00, i01, i10, i10, i01, i11);
        }
      }
      sprigVAO = gl.createVertexArray();
      gl.bindVertexArray(sprigVAO);
      const spUvBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, spUvBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(sUvs), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      const spIdxBuf = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, spIdxBuf);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(sIndices), gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      sprigIndexCount = sIndices.length;

      // Meadow grass blades VAO
      bladeVAO = gl.createVertexArray();
      gl.bindVertexArray(bladeVAO);
      bladeVBO = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, bladeVBO);
      const FLOAT_BYTES = 4;
      const STRIDE_BYTES = 8 * FLOAT_BYTES;
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, STRIDE_BYTES, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 2, gl.FLOAT, false, STRIDE_BYTES, 2 * FLOAT_BYTES);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 3, gl.FLOAT, false, STRIDE_BYTES, 4 * FLOAT_BYTES);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3, 1, gl.FLOAT, false, STRIDE_BYTES, 7 * FLOAT_BYTES);
      gl.bindVertexArray(null);
    }

    function spriteDims(texKey, maxSize) {
      const entry = textures[texKey];
      if (!entry) return [maxSize, maxSize];
      const scale = maxSize / Math.max(entry.w, entry.h);
      return [entry.w * scale, entry.h * scale];
    }

    function sprigDims(texKey, heightPx) {
      const entry = textures[texKey];
      if (!entry) return [heightPx * 0.6, heightPx];
      const scale = heightPx / entry.h;
      return [entry.w * scale, heightPx];
    }

    function rebuildLayout(layout) {
      currentLayout = { ...layout };
      if (!ready) return;

      const { viewW, viewH, pondX, pondY, pondW, pondH, isMobile } = layout;
      const nextKey = `${Math.round(viewW)}x${Math.round(viewH)}:${Math.round(pondX)},${Math.round(pondY)}:${isMobile ? 1 : 0}`;
      if (nextKey === layoutKey) return;
      layoutKey = nextKey;

      steppingStones = [];
      borderStones = [];
      plantCores = [];
      sprigs = [];

      const rng = mulberry32(4219);

      const addStone = (list, key, cx, cy, maxSize, angle, tint = [1, 1, 1], shadowAlpha = 0.42) => {
        const [w, h] = spriteDims(key, maxSize);
        list.push({ tex: textures[key].tex, cx, cy, w, h, angle, tint, shadowAlpha });
      };

      const addCore = (key, cx, cy, maxSize, angle, rootUv, seed, swayAmp) => {
        const [w, h] = spriteDims(key, maxSize);
        plantCores.push({ tex: textures[key].tex, cx, cy, w, h, angle, rootUv, seed, swayAmp });
      };

      const addSprig = (key, rx, ry, heightPx, baseAngle, freq, amp, bendCurve, tintBright = 1.0) => {
        const [w, h] = sprigDims(key, heightPx);
        sprigs.push({
          tex: textures[key].tex,
          rx,
          ry,
          w,
          h,
          baseAngle,
          phase: rng() * Math.PI * 2,
          freq,
          amp,
          bendCurve,
          tintBright,
        });
      };

      if (!isMobile) {
        const px0 = pondX;
        const px1 = pondX + pondW;
        const py0 = pondY;
        const py1 = pondY + pondH;

        // 1. Stepping stones
        addStone(steppingStones, "step1", px0 - 118, py1 - 82, 72, -0.25, [0.95, 0.96, 0.92], 0.34);
        addStone(steppingStones, "step2", px0 - 154, py1 - 12, 76, 0.22, [0.92, 0.94, 0.90], 0.34);
        addStone(steppingStones, "step3", px0 - 135, py1 + 52, 70, -0.15, [0.94, 0.95, 0.90], 0.34);

        addStone(steppingStones, "step2", px1 + 114, py0 + 28, 76, 0.32, [0.96, 0.97, 0.93], 0.34);
        addStone(steppingStones, "step1", px1 + 158, py0 + 106, 80, -0.18, [0.94, 0.96, 0.91], 0.34);
        addStone(steppingStones, "step3", px1 + 178, py0 + 194, 82, 0.14, [0.95, 0.96, 0.92], 0.34);
        addStone(steppingStones, "step1", px1 + 154, py0 + 280, 74, 0.42, [0.93, 0.94, 0.90], 0.34);

        // 2. Mossy river boulders & pebbles framing the pond perimeter
        addStone(borderStones, "boulder5", px0 + 48, py0 + 8, 96, -0.45, [0.95, 0.97, 0.93], 0.44);
        addStone(borderStones, "boulder1", px0 + 126, py0 + 2, 114, -0.10, [0.96, 0.98, 0.94], 0.44);
        addStone(borderStones, "boulder2", px0 + 224, py0 - 6, 108, 0.08, [0.98, 0.99, 0.95], 0.44);
        addStone(borderStones, "pebble", px0 + 306, py0 - 2, 72, 0.40, [0.94, 0.96, 0.92], 0.38);
        addStone(borderStones, "boulder4", px0 + 378, py0 - 8, 112, -0.06, [0.94, 0.92, 0.88], 0.44);
        addStone(borderStones, "boulder3", px0 + 478, py0 - 4, 114, 0.14, [0.97, 0.98, 0.95], 0.44);
        addStone(borderStones, "pebble", px0 + 558, py0 + 10, 74, -0.28, [0.95, 0.97, 0.92], 0.40);

        addStone(borderStones, "boulder5", px0 + 6, py0 + 102, 134, 1.38, [0.95, 0.97, 0.94], 0.46);
        addStone(borderStones, "boulder1", px0 - 6, py0 + 222, 128, 1.72, [0.97, 0.98, 0.93], 0.46);
        addStone(borderStones, "pebble", px0 + 8, py0 + 314, 72, -0.35, [0.95, 0.97, 0.93], 0.40);
        addStone(borderStones, "boulder2", px0 + 18, py0 + 402, 138, 0.62, [0.96, 0.98, 0.94], 0.46);
        addStone(borderStones, "cobble", px0 + 58, py1 - 24, 74, 0.18, [0.94, 0.96, 0.92], 0.40);

        addStone(borderStones, "boulder4", px0 + 132, py1 - 4, 122, 0.08, [0.95, 0.94, 0.88], 0.44);
        addStone(borderStones, "pebble", px0 + 228, py1 + 2, 74, 0.25, [0.95, 0.97, 0.92], 0.40);
        addStone(borderStones, "boulder3", px0 + 306, py1 + 2, 102, -0.14, [0.97, 0.98, 0.94], 0.44);
        addStone(borderStones, "boulder1", px0 + 404, py1 + 0, 118, 0.11, [0.96, 0.98, 0.93], 0.44);
        addStone(borderStones, "cobble", px0 + 474, py1 - 4, 74, -0.45, [0.95, 0.97, 0.92], 0.40);
        addStone(borderStones, "boulder5", px0 + 536, py1 - 12, 122, -0.35, [0.96, 0.98, 0.95], 0.45);

        addStone(borderStones, "boulder2", px1 - 4, py0 + 108, 138, 1.52, [0.97, 0.98, 0.94], 0.46);
        addStone(borderStones, "boulder3", px1 + 8, py0 + 224, 114, 1.78, [0.95, 0.97, 0.94], 0.46);
        addStone(borderStones, "cobble", px1 + 20, py0 + 296, 74, 0.50, [0.95, 0.97, 0.92], 0.40);
        addStone(borderStones, "boulder1", px1 - 8, py0 + 380, 148, 1.48, [0.96, 0.98, 0.94], 0.46);

        // 3. Soft shaded inner bush mounds (nearly stationary root base) + MANY independently swaying leaves/branches!
        // --- Top-left trailing vine shrub ---
        const vx = px0 + 16, vy = py0 + 8;
        addCore("vine", vx, vy, 168, 0.15, [0.3, 0.25], 2.7, 1.0);
        for (let i = 0; i < 16; i++) {
          const ang = 0.25 + (i / 15) * 4.4 + (rng() - 0.5) * 0.24;
          const dist = 6 + rng() * 20;
          const key = i % 3 === 0 ? "partShrubTwig" : "partVine";
          const h = (key === "partVine" ? 74 : 58) + rng() * 32;
          addSprig(
            key,
            vx - 10 + Math.sin(ang) * dist,
            vy - 8 - Math.cos(ang) * dist,
            h,
            ang,
            0.62 + rng() * 0.48,
            4.2 + rng() * 2.8,
            (rng() - 0.5) * 6.5,
            0.94 + rng() * 0.14
          );
        }

        // --- Top-center & bottom-left moss grass tufts (individual blade fans) ---
        const buildGrassCluster = (cx, cy, count, baseH, fanSpan, centerAngle) => {
          addCore("mossTuft", cx, cy, 74, 0.2, [0.5, 0.5], rng() * 10, 0.8);
          for (let i = 0; i < count; i++) {
            const frac = count > 1 ? i / (count - 1) - 0.5 : 0;
            const ang = centerAngle + frac * fanSpan + (rng() - 0.5) * 0.28;
            addSprig(
              i % 2 === 0 ? "partLawnTuft" : "partGrassBlade",
              cx + Math.sin(ang) * 3,
              cy - Math.cos(ang) * 3,
              baseH + rng() * 24,
              ang,
              0.72 + rng() * 0.52,
              4.6 + rng() * 3.0,
              (rng() - 0.5) * 5.0,
              0.92 + rng() * 0.16
            );
          }
        };
        buildGrassCluster(px0 + 286, py0 - 16, 10, 48, Math.PI * 1.75, 0.0);
        buildGrassCluster(px0 - 38, py1 - 24, 10, 46, Math.PI * 1.75, -0.4);

        // --- Mid-left white daisy bush (individual nodding flowers + leaves) ---
        const dlx = px0 - 50, dly = py0 + 195;
        addCore("daisies", dlx, dly, 114, -0.2, [0.5, 0.5], 4.1, 0.9);
        for (let i = 0; i < 6; i++) {
          const ang = (i / 6) * Math.PI * 2 + rng() * 0.4;
          addSprig("partShrubTwig", dlx + Math.sin(ang) * 10, dly - Math.cos(ang) * 10, 50 + rng() * 16, ang, 0.68 + rng() * 0.42, 3.6 + rng() * 2.2, (rng() - 0.5) * 4, 0.94 + rng() * 0.12);
        }
        for (let i = 0; i < 11; i++) {
          const ang = (i / 11) * Math.PI * 2 + (rng() - 0.5) * 0.3;
          const r = 6 + rng() * 20;
          addSprig(i % 2 === 0 ? "partDaisyLg" : "partDaisySm", dlx + Math.sin(ang) * r, dly - Math.cos(ang) * r, 46 + rng() * 22, ang * 0.35 + (rng() - 0.5) * 0.5, 0.65 + rng() * 0.45, 4.0 + rng() * 2.4, (rng() - 0.5) * 4, 0.98 + rng() * 0.06);
        }

        // --- Mid-left broad-leaf hosta (lush mound + 14 independent leaves with tight center fill) ---
        const hx = px0 - 54, hy = py0 + 318;
        addCore("hosta", hx, hy, 126, 0.35, [0.5, 0.5], 6.3, 0.7);
        for (let i = 0; i < 10; i++) {
          const ang = (i / 10) * Math.PI * 2 + (rng() - 0.5) * 0.22;
          addSprig("partHostaLeaf", hx, hy, 56 + rng() * 18, ang, 0.55 + rng() * 0.42, 3.4 + rng() * 2.0, (rng() - 0.5) * 4.5, 0.94 + rng() * 0.14);
        }
        for (let i = 0; i < 4; i++) {
          const ang = (i / 4) * Math.PI * 2 + 0.4 + (rng() - 0.5) * 0.3;
          addSprig("partHostaLeaf", hx - Math.sin(ang) * 6, hy + Math.cos(ang) * 6, 36 + rng() * 10, ang, 0.62 + rng() * 0.4, 2.4 + rng() * 1.4, (rng() - 0.5) * 3, 1.0);
        }

        // --- Top-right woodland fern (lush crown + 11 radiating flexing fronds) ---
        const fx = px1 + 36, fy = py0 + 36;
        addCore("fern", fx, fy, 102, 0.45, [0.5, 0.5], 11.4, 0.8);
        for (let i = 0; i < 11; i++) {
          const ang = (i / 11) * Math.PI * 2 + (rng() - 0.5) * 0.22;
          addSprig("partFern", fx, fy, 56 + rng() * 24, ang, 0.62 + rng() * 0.44, 4.4 + rng() * 2.6, (rng() - 0.5) * 5.0, 0.95 + rng() * 0.12);
        }

        // --- Top-right spiky ornamental pond grass sweeping over water edge ---
        const grx1 = px1 - 24, gry1 = py0 + 18;
        addCore("grass", grx1, gry1, 128, -0.35, [0.5, 0.5], 14.2, 0.9);
        for (let i = 0; i < 15; i++) {
          const ang = -0.35 + (i / 14) * Math.PI * 1.9 + (rng() - 0.5) * 0.22;
          addSprig(i % 3 === 0 ? "partLawnTuft" : "partGrassBlade", grx1 + Math.sin(ang) * 4, gry1 - Math.cos(ang) * 4, 70 + rng() * 34, ang, 0.72 + rng() * 0.52, 5.4 + rng() * 3.4, (rng() - 0.5) * 7.5, 0.94 + rng() * 0.14);
        }

        // --- Mid-right variegated coleus shrub (full dense mound + 12 variegated sprigs) ---
        const cx = px1 + 52, cy = py0 + 148;
        addCore("coleus", cx, cy, 114, 0.25, [0.5, 0.5], 17.5, 0.8);
        for (let i = 0; i < 9; i++) {
          const ang = (i / 9) * Math.PI * 2 + (rng() - 0.5) * 0.26;
          addSprig("partColeusSprig", cx + Math.sin(ang) * 4, cy - Math.cos(ang) * 4, 46 + rng() * 18, ang, 0.60 + rng() * 0.42, 3.6 + rng() * 2.2, (rng() - 0.5) * 4.0, 0.95 + rng() * 0.12);
        }
        for (let i = 0; i < 3; i++) {
          const ang = (i / 3) * Math.PI * 2 + 0.5;
          addSprig("partColeusSprig", cx - Math.sin(ang) * 6, cy + Math.cos(ang) * 6, 34 + rng() * 10, ang, 0.68 + rng() * 0.4, 2.4 + rng() * 1.4, (rng() - 0.5) * 3, 1.0);
        }

        // --- Bottom-right pond grass & white daisy clump ---
        const grx2 = px1 + 38, gry2 = py1 - 12;
        addCore("grass", grx2, gry2, 118, 0.28, [0.5, 0.5], 21.1, 0.9);
        for (let i = 0; i < 12; i++) {
          const ang = (i / 12) * Math.PI * 2 + (rng() - 0.5) * 0.24;
          addSprig(i % 3 === 0 ? "partLawnTuft" : "partGrassBlade", grx2 + Math.sin(ang) * 4, gry2 - Math.cos(ang) * 4, 62 + rng() * 28, ang, 0.72 + rng() * 0.52, 5.0 + rng() * 3.2, (rng() - 0.5) * 6.5, 0.94 + rng() * 0.14);
        }

        const drx = px1 - 24, dry = py1 + 12;
        addCore("daisies", drx, dry, 112, 0.42, [0.5, 0.5], 24.8, 0.9);
        for (let i = 0; i < 5; i++) {
          const ang = (i / 5) * Math.PI * 2 + rng() * 0.4;
          addSprig("partShrubTwig", drx + Math.sin(ang) * 14, dry - Math.cos(ang) * 14, 48 + rng() * 16, ang, 0.65 + rng() * 0.42, 3.4 + rng() * 2.0, (rng() - 0.5) * 4, 0.94 + rng() * 0.12);
        }
        for (let i = 0; i < 10; i++) {
          const ang = (i / 10) * Math.PI * 2 + (rng() - 0.5) * 0.3;
          const r = 6 + rng() * 20;
          addSprig(i % 2 === 0 ? "partDaisyLg" : "partDaisySm", drx + Math.sin(ang) * r, dry - Math.cos(ang) * r, 46 + rng() * 20, ang * 0.32 + (rng() - 0.5) * 0.5, 0.62 + rng() * 0.45, 3.8 + rng() * 2.2, (rng() - 0.5) * 4, 0.98 + rng() * 0.06);
        }
      } else {
        // Mobile portrait: subtle corner mossy stones & independently swaying corner branches/flowers
        addStone(borderStones, "boulder1", 34, 8, 86, -0.18, [0.95, 0.98, 0.94], 0.42);
        addStone(borderStones, "pebble", 112, -8, 58, 0.2, [0.94, 0.96, 0.92], 0.38);
        addStone(borderStones, "boulder3", viewW - 26, 14, 82, 0.35, [0.96, 0.98, 0.94], 0.42);
        addStone(borderStones, "boulder2", 24, viewH - 10, 88, 0.32, [0.96, 0.98, 0.94], 0.42);
        addStone(borderStones, "boulder4", viewW - 24, viewH - 6, 94, -0.22, [0.95, 0.94, 0.90], 0.42);

        addCore("vine", 12, 16, 86, 0.2, [0.22, 0.18], 2.7, 0.8);
        for (let i = 0; i < 7; i++) {
          const ang = 1.6 + (i / 6) * 1.45;
          addSprig("partVine", 8 + rng() * 14, 6 + rng() * 14, 56 + rng() * 24, ang, 0.65 + rng() * 0.4, 3.8 + rng() * 2.2, (rng() - 0.5) * 5, 0.96);
        }

        addCore("grass", viewW - 14, 22, 74, -0.45, [0.75, 0.25], 14.2, 0.9);
        for (let i = 0; i < 7; i++) {
          const ang = -1.6 - (i / 6) * 1.3;
          addSprig("partGrassBlade", viewW - 6 - rng() * 12, 10 + rng() * 14, 58 + rng() * 24, ang, 0.72 + rng() * 0.42, 4.6 + rng() * 2.6, (rng() - 0.5) * 5, 0.96);
        }

        addCore("hosta", 12, viewH - 18, 72, 0.4, [0.2, 0.8], 6.3, 0.7);
        for (let i = 0; i < 5; i++) {
          const ang = 0.2 + (i / 4) * 1.3;
          addSprig("partHostaLeaf", 8 + rng() * 12, viewH - 8 - rng() * 12, 46 + rng() * 14, ang, 0.58 + rng() * 0.35, 3.0 + rng() * 1.8, (rng() - 0.5) * 3, 0.96);
        }

        addCore("daisies", viewW - 18, viewH - 18, 72, -0.3, [0.75, 0.78], 24.8, 0.8);
        for (let i = 0; i < 6; i++) {
          const ang = -0.35 + (rng() - 0.5) * 0.9;
          addSprig(i % 2 === 0 ? "partDaisyLg" : "partDaisySm", viewW - 8 - rng() * 28, viewH - 8 - rng() * 24, 42 + rng() * 14, ang, 0.65 + rng() * 0.4, 3.4 + rng() * 1.8, (rng() - 0.5) * 3, 0.99);
        }
      }

      // 4. Calm meadow grass blades across the lawn & tucked around stones
      const bladeVerts = [];
      const SEGS = 3;
      const px0 = pondX;
      const py0 = pondY;
      const px1 = pondX + pondW;
      const py1 = pondY + pondH;

      function pushBlade(bx, by, len, angle, width, phase) {
        const tipX = Math.cos(angle) * len;
        const tipY = Math.sin(angle) * len;
        for (let s = 0; s < SEGS; s++) {
          const t0 = s / SEGS;
          const t1 = (s + 1) / SEGS;
          bladeVerts.push(
            bx, by, tipX, tipY, t0, phase, width, -1,
            bx, by, tipX, tipY, t0, phase, width, 1,
            bx, by, tipX, tipY, t1, phase, width, -1,

            bx, by, tipX, tipY, t0, phase, width, 1,
            bx, by, tipX, tipY, t1, phase, width, 1,
            bx, by, tipX, tipY, t1, phase, width, -1
          );
        }
      }

      if (!isMobile) {
        const targetCount = 1200;
        let placed = 0;
        for (let attempt = 0; attempt < 4000 && placed < targetCount; attempt++) {
          const bx = rng() * viewW;
          const by = rng() * viewH;
          const inPondX = bx > px0 - 12 && bx < px1 + 12;
          const inPondY = by > py0 - 12 && by < py1 + 12;
          if (inPondX && inPondY) continue;

          let onStone = false;
          for (const st of steppingStones) {
            if (Math.hypot(bx - st.cx, by - st.cy) < Math.min(st.w, st.h) * 0.44) {
              onStone = true;
              break;
            }
          }
          if (onStone) continue;

          const nearRim = bx > px0 - 44 && bx < px1 + 44 && by > py0 - 44 && by < py1 + 44;
          const len = (nearRim ? 11 : 7.5) + rng() * (nearRim ? 14 : 9.5);
          const angle = -Math.PI * 0.5 + (rng() - 0.5) * 2.4;
          const width = 1.45 + rng() * 1.1;
          pushBlade(bx, by, len, angle, width, rng() * 6.283);
          placed++;
        }
      }

      gl.bindBuffer(gl.ARRAY_BUFFER, bladeVBO);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(bladeVerts), gl.STATIC_DRAW);
      bladeIndexCount = bladeVerts.length / 8;
    }

    async function load() {
      initShaders();
      const entries = Object.entries(GARDEN_ASSETS);
      const imgs = await Promise.all(entries.map(([, src]) => loadImage(src)));
      for (let i = 0; i < entries.length; i++) {
        const [key] = entries[i];
        const im = imgs[i];
        textures[key] = {
          tex: createSpriteTexture(gl, im, key === "grassLawn"),
          w: im.width,
          h: im.height,
        };
      }
      ready = true;
      layoutKey = "";
      rebuildLayout(currentLayout);
    }

    function drawSpriteList(list, layout, time, sunShadow) {
      if (!list.length) return;
      const { viewW, viewH, pondX, pondY, pondW, pondH } = layout;

      gl.useProgram(spriteProg);
      gl.uniform2f(spriteU.viewSize, viewW, viewH);
      gl.uniform4f(spriteU.pondRect, pondX, pondY, pondW, pondH);
      gl.uniform1f(spriteU.time, time);
      gl.uniform1i(spriteU.tex, 0);
      gl.bindVertexArray(spriteQuadVAO);
      gl.activeTexture(gl.TEXTURE0);

      gl.uniform1f(spriteU.isShadow, 1.0);
      gl.uniform2f(spriteU.shadowOffset, sunShadow.x, sunShadow.y);
      for (const s of list) {
        gl.bindTexture(gl.TEXTURE_2D, s.tex);
        gl.uniform2f(spriteU.center, s.cx, s.cy);
        gl.uniform2f(spriteU.size, s.w * 1.02, s.h * 1.02);
        gl.uniform1f(spriteU.angle, s.angle);
        gl.uniform1f(spriteU.shadowAlpha, s.shadowAlpha);
        gl.uniform3f(spriteU.tint, 1, 1, 1);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }

      gl.uniform1f(spriteU.isShadow, 0.0);
      gl.uniform2f(spriteU.shadowOffset, 0.0, 0.0);
      for (const s of list) {
        gl.bindTexture(gl.TEXTURE_2D, s.tex);
        gl.uniform2f(spriteU.center, s.cx, s.cy);
        gl.uniform2f(spriteU.size, s.w, s.h);
        gl.uniform1f(spriteU.angle, s.angle);
        gl.uniform1f(spriteU.shadowAlpha, 1.0);
        gl.uniform3f(spriteU.tint, s.tint[0], s.tint[1], s.tint[2]);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      gl.bindVertexArray(null);
    }

    function renderGround(layout, time) {
      if (!ready) return;
      rebuildLayout(layout);
      const { viewW, viewH, pondX, pondY, pondW, pondH, isMobile } = layout;

      if (!isMobile) {
        const sunShadow = computeSunShadow(time);
        gl.disable(gl.BLEND);
        gl.useProgram(lawnProg);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, textures.grassLawn.tex);
        gl.uniform1i(lawnU.grassTex, 0);
        gl.uniform2f(lawnU.viewSize, viewW, viewH);
        gl.uniform4f(lawnU.pondRect, pondX, pondY, pondW, pondH);
        gl.uniform1f(lawnU.time, time);
        gl.bindVertexArray(quadVAO);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        gl.bindVertexArray(null);

        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        drawSpriteList(steppingStones, layout, time, { x: sunShadow.x * 0.65, y: sunShadow.y * 0.65 });
      }
    }

    function renderForeground(layout, time, pointerWorld, pointerActive) {
      if (!ready) return;
      rebuildLayout(layout);
      const { viewW, viewH, pondX, pondY, pondW, pondH } = layout;
      const sunShadow = computeSunShadow(time);

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      // 1. Calm wind-swaying meadow grass blades
      if (bladeIndexCount > 0) {
        gl.useProgram(bladeProg);
        gl.uniform2f(bladeU.viewSize, viewW, viewH);
        gl.uniform1f(bladeU.time, time);
        gl.uniform2f(bladeU.pointerWorld, pointerWorld.x, pointerWorld.y);
        gl.uniform1f(bladeU.pointerActive, pointerActive ? 1.0 : 0.0);
        gl.uniform4f(bladeU.pondRect, pondX, pondY, pondW, pondH);
        gl.bindVertexArray(bladeVAO);
        gl.drawArrays(gl.TRIANGLES, 0, bladeIndexCount);
        gl.bindVertexArray(null);
      }

      // 2. Mossy boulder rim with slowly shifting diurnal shadows
      drawSpriteList(borderStones, layout, time, sunShadow);

      // 3. Shaded inner shrub mounds (anchored root depth beneath leaves)
      if (plantCores.length > 0) {
        gl.useProgram(foliageProg);
        gl.uniform2f(foliageU.viewSize, viewW, viewH);
        gl.uniform4f(foliageU.pondRect, pondX, pondY, pondW, pondH);
        gl.uniform1f(foliageU.time, time);
        gl.uniform1i(foliageU.tex, 0);
        gl.bindVertexArray(foliageVAO);
        gl.activeTexture(gl.TEXTURE0);

        gl.uniform1f(foliageU.isShadow, 1.0);
        gl.uniform1f(foliageU.shadowAlpha, 0.34);
        gl.uniform2f(foliageU.shadowOffset, sunShadow.x, sunShadow.y);
        for (const p of plantCores) {
          gl.bindTexture(gl.TEXTURE_2D, p.tex);
          gl.uniform2f(foliageU.center, p.cx, p.cy);
          gl.uniform2f(foliageU.size, p.w, p.h);
          gl.uniform1f(foliageU.angle, p.angle);
          gl.uniform2f(foliageU.rootUv, p.rootUv[0], p.rootUv[1]);
          gl.uniform1f(foliageU.seed, p.seed);
          gl.uniform1f(foliageU.swayAmp, p.swayAmp);
          gl.drawElements(gl.TRIANGLES, foliageIndexCount, gl.UNSIGNED_SHORT, 0);
        }

        gl.uniform1f(foliageU.isShadow, 0.0);
        gl.uniform1f(foliageU.shadowAlpha, 1.0);
        gl.uniform2f(foliageU.shadowOffset, 0.0, 0.0);
        for (const p of plantCores) {
          gl.bindTexture(gl.TEXTURE_2D, p.tex);
          gl.uniform2f(foliageU.center, p.cx, p.cy);
          gl.uniform2f(foliageU.size, p.w, p.h);
          gl.uniform1f(foliageU.angle, p.angle);
          gl.uniform2f(foliageU.rootUv, p.rootUv[0], p.rootUv[1]);
          gl.uniform1f(foliageU.seed, p.seed);
          gl.uniform1f(foliageU.swayAmp, p.swayAmp);
          gl.drawElements(gl.TRIANGLES, foliageIndexCount, gl.UNSIGNED_SHORT, 0);
        }
        gl.bindVertexArray(null);
      }

      // 4. Individual articulated branches, leaves, fronds, grass blades & flowers swaying independently
      if (sprigs.length > 0) {
        gl.useProgram(sprigProg);
        gl.uniform2f(sprigU.viewSize, viewW, viewH);
        gl.uniform4f(sprigU.pondRect, pondX, pondY, pondW, pondH);
        gl.uniform1f(sprigU.time, time);
        gl.uniform2f(sprigU.pointerWorld, pointerWorld.x, pointerWorld.y);
        gl.uniform1f(sprigU.pointerActive, pointerActive ? 1.0 : 0.0);
        gl.uniform1i(sprigU.tex, 0);
        gl.bindVertexArray(sprigVAO);
        gl.activeTexture(gl.TEXTURE0);

        gl.uniform1f(sprigU.isShadow, 1.0);
        gl.uniform1f(sprigU.shadowAlpha, 0.28);
        gl.uniform2f(sprigU.shadowOffset, sunShadow.x * 0.9, sunShadow.y * 0.9);
        gl.uniform1f(sprigU.tintBright, 1.0);
        for (const s of sprigs) {
          gl.bindTexture(gl.TEXTURE_2D, s.tex);
          gl.uniform2f(sprigU.rootPos, s.rx, s.ry);
          gl.uniform2f(sprigU.size, s.w, s.h);
          gl.uniform1f(sprigU.baseAngle, s.baseAngle);
          gl.uniform1f(sprigU.phase, s.phase);
          gl.uniform1f(sprigU.freq, s.freq);
          gl.uniform1f(sprigU.amp, s.amp);
          gl.uniform1f(sprigU.bendCurve, s.bendCurve);
          gl.drawElements(gl.TRIANGLES, sprigIndexCount, gl.UNSIGNED_SHORT, 0);
        }

        gl.uniform1f(sprigU.isShadow, 0.0);
        gl.uniform1f(sprigU.shadowAlpha, 1.0);
        gl.uniform2f(sprigU.shadowOffset, 0.0, 0.0);
        for (const s of sprigs) {
          gl.bindTexture(gl.TEXTURE_2D, s.tex);
          gl.uniform2f(sprigU.rootPos, s.rx, s.ry);
          gl.uniform2f(sprigU.size, s.w, s.h);
          gl.uniform1f(sprigU.baseAngle, s.baseAngle);
          gl.uniform1f(sprigU.phase, s.phase);
          gl.uniform1f(sprigU.freq, s.freq);
          gl.uniform1f(sprigU.amp, s.amp);
          gl.uniform1f(sprigU.bendCurve, s.bendCurve);
          gl.uniform1f(sprigU.tintBright, s.tintBright);
          gl.drawElements(gl.TRIANGLES, sprigIndexCount, gl.UNSIGNED_SHORT, 0);
        }
        gl.bindVertexArray(null);
      }
    }

    return {
      load,
      renderGround,
      renderForeground,
      reinitAfterContextLoss: load,
    };
  };
})();
