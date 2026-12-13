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
  const activePointers = new Map();
  const ringData = new Float32Array(24);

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

  let bgU = null;
  let koiU = null;
  let blurU = null;
  let waterU = null;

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

    bgProgram = createProgram(fullscreenVS, bgFS);
    koiProgram = createProgram(koiVS, koiFS);
    blurProgram = createProgram(fullscreenVS, blurFS);
    waterProgram = createProgram(fullscreenVS, waterFS);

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

  function pickNewTarget(koi, preferredAngle = null, escapeMinDist = 0) {
    let bestX = pondW * 0.5;
    let bestY = pondH * 0.5;
    let bestScore = -1e9;

    // During calm roaming fish can dip past pond edges; startled escapes steer into open visible pond
    const overEdge = escapeMinDist > 0 ? -18 : isFullScreenMobile ? 42 : 54;
    const preferBorder = preferredAngle === null && Math.random() < 0.55;

    for (let attempt = 0; attempt < 24; attempt++) {
      let cx;
      let cy;
      if (preferredAngle !== null && attempt < 8) {
        const dist =
          escapeMinDist > 0
            ? escapeMinDist + Math.random() * 110
            : 160 + Math.random() * 165;
        cx = clamp(koi.x + Math.cos(preferredAngle) * dist, -overEdge, pondW + overEdge);
        cy = clamp(koi.y + Math.sin(preferredAngle) * dist, -overEdge, pondH + overEdge);
      } else if (preferBorder && attempt < 10) {
        const side = Math.floor(Math.random() * 4);
        if (side === 0) {
          cx = -overEdge + Math.random() * 48;
          cy = 20 + Math.random() * (pondH - 40);
        } else if (side === 1) {
          cx = pondW + overEdge - Math.random() * 48;
          cy = 20 + Math.random() * (pondH - 40);
        } else if (side === 2) {
          cx = 20 + Math.random() * (pondW - 40);
          cy = -overEdge + Math.random() * 48;
        } else {
          cx = 20 + Math.random() * (pondW - 40);
          cy = pondH + overEdge - Math.random() * 48;
        }
      } else {
        cx = -overEdge + Math.random() * (pondW + overEdge * 2);
        cy = -overEdge + Math.random() * (pondH + overEdge * 2);
      }

      if (!isPointClearOfObstacles(cx, cy, 26)) continue;
      const dSelf = Math.hypot(cx - koi.x, cy - koi.y);
      if (dSelf < 120) continue;

      let minOtherDist = 9999;
      for (const other of kois) {
        if (other === koi) continue;
        minOtherDist = Math.min(minOtherDist, Math.hypot(cx - other.targetX, cy - other.targetY));
      }

      const pathBonus = isSegmentClearOfObstacles(koi.x, koi.y, cx, cy, 12) ? 160 : 0;
      const score = dSelf * 0.75 + Math.min(minOtherDist, 260) + pathBonus;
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

  function updateKois(dt) {
    // Allow fish to swim freely past the pond border and gracefully arc back in
    const outerLimit = 105;

    for (let idx = 0; idx < kois.length; idx++) {
      const koi = kois[idx];
      koi.noiseTime += dt;
      koi.targetTimer += dt;
      if (koi.rockSlideLock > 0) koi.rockSlideLock = Math.max(0, koi.rockSlideLock - dt);
      if (koi.scareCooldown > 0) koi.scareCooldown = Math.max(0, koi.scareCooldown - dt);

      // 1. Burst-and-glide (kick-and-coast) calm swimming + C-start dart -> gradual settle
      koi.kickPhase += dt * (0.36 + 0.14 * (koi.seed % 3));
      const kickWave = Math.pow(0.5 + 0.5 * Math.sin(koi.kickPhase), 2.4);
      const calmTargetSpeed = koi.baseSpeed * (0.45 + 0.95 * kickWave);

      let targetSpeed = calmTargetSpeed;
      let isTurningEscape = false;
      let burstTurnBoost = 1;
      let speedLerp = 1 - Math.exp(-2.6 * dt);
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
          const settleFloor = koi.baseSpeed * 0.48;
          const dartTailSpeed = koi.burstPeakSpeed * 0.72;
          const settledSpeed = settleFloor + (dartTailSpeed - settleFloor) * decel;
          // Smoothly blend back into calm kick-and-coast over the last 25% of settling
          const calmBlend = smoothstep(0.75, 1.0, p);
          targetSpeed = settledSpeed + (calmTargetSpeed - settledSpeed) * calmBlend;
          speedLerp = 1 - Math.exp(-5.5 * dt);
          burstTurnBoost = 1.05;
        }
      }

      koi.currentSpeed += (targetSpeed - koi.currentSpeed) * speedLerp;

      const distToTarget = Math.hypot(koi.targetX - koi.x, koi.targetY - koi.y);
      if ((distToTarget < 34 && koi.burstTimer <= 0.7) || koi.targetTimer > 9.5) {
        pickNewTarget(koi);
      }

      // 2. Smooth roaming attraction + subtle continuous noise weaving
      const desiredAngle = isTurningEscape
        ? koi.escapeAngle
        : Math.atan2(koi.targetY - koi.y, koi.targetX - koi.x);
      const targetErr = wrapAngle(desiredAngle - koi.angle);
      const targetTurn = clamp(
        targetErr * (isTurningEscape ? 6.5 : 1.15) * burstTurnBoost,
        isTurningEscape ? -22.0 : -4.8,
        isTurningEscape ? 22.0 : 4.8
      );

      const n1 = noise1D(koi.noiseTime * 0.36 + koi.seed);
      const n2 = noise1D(koi.noiseTime * 0.92 + koi.seed * 1.7 + 43.3);
      const wanderTurn = (n1 * 0.28 + n2 * 0.12) * (koi.burstTimer > 0 ? 0.15 : 1);

      // 3. Soft return-to-pond steering when near/past borders (keeps startled bursts arcing inside view)
      let centerPullTurn = 0;
      const beyondMargin = koi.burstTimer > 0 ? 8 : 34;
      const overLeft = Math.max(0, -beyondMargin - koi.x) / 52;
      const overRight = Math.max(0, koi.x - (pondW + beyondMargin)) / 52;
      const overTop = Math.max(0, -beyondMargin - koi.y) / 52;
      const overBottom = Math.max(0, koi.y - (pondH + beyondMargin)) / 52;
      const edgePressure = Math.max(overLeft, overRight, overTop, overBottom);
      if (edgePressure > 0) {
        const centerAngle = Math.atan2(pondH * 0.5 - koi.y, pondW * 0.5 - koi.x);
        const centerErr = wrapAngle(centerAngle - koi.angle);
        centerPullTurn = centerErr * clamp(edgePressure, 0, 2.2) * (koi.burstTimer > 0 ? 3.2 : 2.2);
        if (edgePressure > 0.55 && (koi.burstTimer <= 0.4 || escapeElapsed > 0.28)) {
          pickNewTarget(koi, centerAngle + (Math.random() - 0.5) * 0.7, koi.burstTimer > 0 ? 220 : 0);
        }
      }

      // 4. Committed tangential rock avoidance (checks snout + lookahead so fish bank cleanly around rocks)
      let obstacleTurn = 0;
      const snoutFwd = Math.max(24, (koi.w - koi.px) * 0.65);
      const sxPos = koi.x + Math.cos(koi.angle) * snoutFwd;
      const syPos = koi.y + Math.sin(koi.angle) * snoutFwd;
      const lookAhead = snoutFwd + 32 + koi.currentSpeed * 0.42;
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

        const safeR = obs.r + 38;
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
          obstacleTurn += avoidErr * urgency * 5.4 * speedFactor;

          const burstPastSnap = koi.burstTimer <= 0 || koi.burstDuration - koi.burstTimer > 0.25;
          if (minD < obs.r + 30 && burstPastSnap && koi.targetTimer > 0.2) {
            pickNewTarget(koi, slideAngle);
          }
        }
      }

      // 5. Proactive predictive collision avoidance so fish never overlap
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

        const avoidDist = koi.burstTimer > 0 || other.burstTimer > 0 ? 122 : 96;
        if (distNow < 126 || distPred < avoidDist) {
          const useX = distPred < distNow ? predX : dpX;
          const useY = distPred < distNow ? predY : dpY;
          const awayAngle = Math.atan2(useY, useX);
          let err = wrapAngle(awayAngle - koi.angle);
          if (Math.abs(err) > 2.65) {
            err = (koi.id < other.id ? 1 : -1) * 1.4;
          }
          const urgency = Math.max(
            clamp((126 - distNow) / 64, 0, 1.8),
            clamp((avoidDist - distPred) / 58, 0, 1.8)
          );
          const dodgeBoost = koi.burstTimer > 0 || other.burstTimer > 0 ? 3.4 : 2.4;
          fishAvoidTurn += err * urgency * dodgeBoost;

          if (distNow < 104 && koi.burstTimer <= 0 && koi.targetTimer > 0.6) {
            pickNewTarget(koi, awayAngle);
          }
        }
      }

      const dodgeCap = Math.abs(fishAvoidTurn) > 1.1 ? 3.2 : 1.65;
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
          : 1 - Math.exp(-4.5 * dt);
      koi.angVel += (desiredTurnRate - koi.angVel) * angInertia;
      koi.angle = wrapAngle(koi.angle + koi.angVel * dt);

      const targetTurnBend = clamp(koi.angVel * 9.5, -20, 20);
      koi.smoothTurnBend += (targetTurnBend - koi.smoothTurnBend) * (1 - Math.exp(-8.5 * dt));

      koi.x = clamp(koi.x + Math.cos(koi.angle) * koi.currentSpeed * dt, -outerLimit, pondW + outerLimit);
      koi.y = clamp(koi.y + Math.sin(koi.angle) * koi.currentSpeed * dt, -outerLimit, pondH + outerLimit);

      for (let j = 0; j < kois.length; j++) {
        if (j === idx) continue;
        const other = kois[j];
        const dx = koi.x - other.x;
        const dy = koi.y - other.y;
        const d = Math.hypot(dx, dy);
        const minSep = 78;
        if (d < minSep && d > 0.01) {
          const push = (minSep - d) * 0.35;
          koi.x = clamp(koi.x + (dx / d) * push, -outerLimit, pondW + outerLimit);
          koi.y = clamp(koi.y + (dy / d) * push, -outerLimit, pondH + outerLimit);
        }
      }

      const pushSnoutFwd = Math.max(24, (koi.w - koi.px) * 0.65);
      for (const obs of activeObstacles) {
        const dx = koi.x - obs.x;
        const dy = koi.y - obs.y;
        const d = Math.hypot(dx, dy);
        const minR = obs.r + 18;
        if (d < minR && d > 0.01) {
          const nx = dx / d;
          const ny = dy / d;
          koi.x = obs.x + nx * minR;
          koi.y = obs.y + ny * minR;
          const tangent = wrapAngle(Math.atan2(ny, nx) + koi.slideDir * Math.PI * 0.5);
          koi.angle = wrapAngle(koi.angle + wrapAngle(tangent - koi.angle) * 0.32);
          koi.currentSpeed = Math.max(koi.currentSpeed, koi.baseSpeed * 0.65);
        } else {
          const psx = koi.x + Math.cos(koi.angle) * pushSnoutFwd;
          const psy = koi.y + Math.sin(koi.angle) * pushSnoutFwd;
          const sdx = psx - obs.x;
          const sdy = psy - obs.y;
          const sd = Math.hypot(sdx, sdy);
          const sMinR = obs.r + 10;
          if (sd < sMinR && sd > 0.01) {
            const nx = sdx / sd;
            const ny = sdy / sd;
            const pushOut = sMinR - sd;
            koi.x += nx * pushOut;
            koi.y += ny * pushOut;
            const tangent = wrapAngle(Math.atan2(ny, nx) + koi.slideDir * Math.PI * 0.5);
            koi.angle = wrapAngle(koi.angle + wrapAngle(tangent - koi.angle) * 0.35);
            koi.currentSpeed = Math.max(koi.currentSpeed, koi.baseSpeed * 0.65);
          }
        }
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

    // 3. Final water pass to screen
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.useProgram(waterProgram);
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
    const px = ((clientX - rect.left) / rect.width) * pondW;
    const py = ((clientY - rect.top) / rect.height) * pondH;
    return {
      px,
      py,
      sx: px / SIM_SCALE,
      sy: py / SIM_SCALE,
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
    if (canvas.setPointerCapture) {
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch (_err) {
        // Ignore capture errors on synthetic events
      }
    }
    activePointers.set(e.pointerId, pos);
    dropClickSplash(pos.sx, pos.sy);
    scatterKoisNear(pos.px, pos.py);
  }

  function handlePointerMove(e) {
    const pos = clientToPond(e.clientX, e.clientY);
    if (!pos) return;

    if (e.pointerType !== "mouse" && !activePointers.has(e.pointerId)) {
      return;
    }

    const prev = activePointers.get(e.pointerId);
    if (prev) {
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

    activePointers.set(e.pointerId, pos);
  }

  function handlePointerEnd(e) {
    activePointers.delete(e.pointerId);
  }

  function updateCanvasSize() {
    const mobile = window.innerWidth <= 768;
    const availW = mobile ? window.innerWidth : stage.clientWidth;
    const availH = mobile ? window.innerHeight : stage.clientHeight;
    if (!availW || !availH) return;

    let cssW;
    let cssH;

    if (mobile) {
      cssW = availW;
      cssH = availH;
      // Scale logical pond slightly tighter on mobile so fish & rocks look rich and prominent
      const targetLogicalW = availH > availW ? 344 : Math.round((344 * (availW / availH)) / 2) * 2;
      const targetLogicalH = Math.round((targetLogicalW * (availH / availW)) / 2) * 2;
      updateLayoutGeometry(
        Math.max(300, targetLogicalW),
        Math.max(300, targetLogicalH),
        true
      );
    } else {
      updateLayoutGeometry(BASE_POND_W, BASE_POND_H, false);
      const aspect = pondW / pondH;
      cssW = availW;
      cssH = cssW / aspect;
      if (cssH > availH) {
        cssH = availH;
        cssW = cssH * aspect;
      }
      cssW = Math.max(160, Math.floor(cssW));
      cssH = Math.max(125, Math.floor(cssH));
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
      }
    });
    canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      glInitialized = false;
    });
    canvas.addEventListener("webglcontextrestored", async () => {
      initShaders();
      await Promise.all([initBackground(), initKois()]);
      for (const koi of kois) {
        updateKoiMesh(koi);
      }
      uploadRippleTexture();
      lastTime = 0;
      accumulator = 0;
      renderWebGLScene();
    });
  }

  async function main() {
    initShaders();
    updateCanvasSize();
    bindEvents();

    await Promise.all([initBackground(), initKois()]);
    for (const koi of kois) {
      updateKoiMesh(koi);
    }
    uploadRippleTexture();
    ready = true;
    renderWebGLScene();
    requestAnimationFrame(tick);
  }

  main().catch((err) => {
    console.error("Koi pond initialization failed:", err);
  });
})();
