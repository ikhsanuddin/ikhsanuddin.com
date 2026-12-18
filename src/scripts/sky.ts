// Star-trail sky behind About me, and the funnel into Work, in WebGL2.
// The sky turns clockwise around a pivot 20% of the viewport height above the
// top centre, like a long exposure: stars enter on the right, sweep down and
// leave on the left. Stars near the pointer brighten. In Work a warm V of light
// rises from the bottom, sucks the stars in, floods the screen with the page
// colour and sends the same stars back out to draw the four terminal cards and
// the ASCII portrait.

const VERT = `#version 300 es
in vec2 aCorner;
in vec4 aStar;   // area-uniform radius 0..1, start angle, size px, seed
in vec3 aColor;  // premultiplied by the star's own brightness
in vec3 aTarget; // terminal card 0..3 or the face (4), then u, v inside it (dark theme art)
in vec2 aInk;    // the face target on the light page, in the light theme art
uniform vec2 uView, uPivot, uRange, uMouse, uThroat;
uniform vec4 uMask;
uniform vec4 uCard[5];
uniform float uTime, uOmega, uTrail, uSuck, uBuild, uCards, uInkMix;
uniform vec3 uInk;
out vec2 vLocal;
out float vLen, vSize, vAlpha;
out vec3 vColor;
void main() {
  float r = sqrt(mix(uRange.x * uRange.x, uRange.y * uRange.y, aStar.x));
  // Half a turn is enough: the wrap from pi back to 0 happens above the top edge.
  float th = mod(aStar.y + uOmega * uTime, 3.14159265);
  vec2 dir = vec2(cos(th), sin(th));
  vec2 tang = vec2(-dir.y, dir.x); // direction of travel, clockwise on screen
  vec2 head = uPivot + r * dir;
  float len = r * uTrail;
  float alpha = 1.0;
  float size = aStar.z;
  float even = 0.0; // built stars settle into even dots so the shapes read

  // Sucked in: nearer stars go first, each speeding up into the throat.
  float delay = min(distance(head, uThroat) / length(uView) * 0.5, 0.55);
  float ks = clamp((uSuck - delay) / 0.45, 0.0, 1.0);
  ks *= ks;
  if (ks > 0.0) {
    tang = normalize(uThroat - head + 0.001);
    len = mix(len, 90.0, sin(ks * 3.14159));
    head = mix(head, uThroat, ks);
    alpha = 1.0 - smoothstep(0.75, 1.0, ks);
  }
  // Built out: the same stars fly from the throat to a dot on a card or the face.
  // Face stars land where the glyphs of that theme's portrait are: bright dots on
  // the dark page, ink dots on the light one, so neither reads as a negative.
  if (uBuild > 0.0) {
    bool face = aTarget.x > 3.5;
    vec4 c = uCard[int(aTarget.x)];
    vec2 target = c.xy + (face && uInkMix > 0.5 ? aInk : aTarget.yz) * c.zw;
    float kb = clamp((uBuild - aStar.w * 0.4) / 0.6, 0.0, 1.0);
    kb = 1.0 - pow(1.0 - kb, 3.0);
    // Card stars settle into dashes: along the edges for the outline, flat for text rows.
    vec2 fly = normalize(target - uThroat + 0.001);
    bool side = aTarget.y < 0.001 || aTarget.y > 0.999;
    bool edge = side || aTarget.z < 0.001 || aTarget.z > 0.999;
    vec2 rest = side ? vec2(0.0, 1.0) : vec2(1.0, 0.0);
    float settle = face ? 0.0 : smoothstep(0.6, 1.0, kb);
    tang = normalize(mix(fly, rest * sign(dot(fly, rest) + 0.0001), settle));
    len = 50.0 * sin(kb * 3.14159) + settle * (edge ? 18.0 : 8.0);
    head = mix(uThroat, target, kb);
    alpha = smoothstep(0.0, 0.12, kb) * (1.0 - uCards);
    even = kb;
    size = mix(size, face ? 2.6 : 1.8, kb);
  }
  dir = vec2(tang.y, -tang.x);

  float near = 1.0 - smoothstep(0.0, 170.0, distance(head, uMouse));
  vec2 outside = max(max(uMask.xy - head, head - uMask.zw), 0.0);
  float inText = 1.0 - smoothstep(0.0, 80.0, length(outside));
  float tw = 0.72 + 0.28 * sin(uTime * (0.7 + aStar.w * 2.3) + aStar.w * 61.0);
  tw = mix(tw, 0.95, even);

  vSize = size * (1.0 + near * 0.6);
  vLen = len;
  float s = vSize * 2.6;
  float along = mix(-vLen - s, s, aCorner.x * 0.5 + 0.5);
  vLocal = vec2(along, aCorner.y * s);
  vAlpha = (tw * mix(1.0, 0.22, inText) + near * 1.1) * alpha;
  // On the light page the built dots take the ink colour, or they would vanish.
  float lum = max(max(aColor.r, aColor.g), aColor.b);
  vec3 col = mix(aColor, aColor / lum, even);
  vColor = mix(col, uInk * mix(lum, 1.0, even), uInkMix);
  vec2 p = head + tang * along + dir * vLocal.y;
  gl_Position = vec4(p.x / uView.x * 2.0 - 1.0, 1.0 - p.y / uView.y * 2.0, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
in vec2 vLocal;
in float vLen, vSize, vAlpha;
in vec3 vColor;
out vec4 o;
void main() {
  float cu = clamp(vLocal.x, -vLen, 0.0);
  float k = 1.0 + cu / max(vLen, 0.001); // 1 at the star, 0 at the end of its trail
  float d2 = dot(vLocal, vLocal) / (vSize * vSize);
  float t2 = (pow(vLocal.x - cu, 2.0) + vLocal.y * vLocal.y) / (vSize * vSize * 0.3);
  float a = min((exp(-d2) + 0.22 * exp(-d2 / 6.0) + 0.3 * k * k * exp(-t2)) * vAlpha, 1.0);
  o = vec4(vColor * a, a);
}`;

// The funnel: a full-screen pass drawn under the stars.
const LIGHT_VERT = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const LIGHT_FRAG = `#version 300 es
precision highp float;
uniform vec2 uView;
uniform float uDpr, uRise, uFlood, uDim;
uniform vec3 uBg;
out vec4 o;
void main() {
  vec2 p = gl_FragCoord.xy / uDpr;
  float x = (p.x - uView.x * 0.5) / uView.y; // in viewport heights, 0 at the centre
  float h = max(p.y / uView.y - mix(-0.45, -0.06, uRise), 0.0); // above the V's tip
  float halfW = pow(h, 0.85) * mix(0.16, 0.62, uRise) + uFlood * 2.5;
  float inside = smoothstep(-0.08, 0.24, halfW - abs(x));
  float lift = 1.0 - smoothstep(0.0, mix(0.5, 1.6, uRise) + uFlood * 3.0, h);
  float i = clamp(inside * lift * smoothstep(0.0, 0.12, uRise + uFlood), 0.0, 1.0);
  // Maroon rim, rust, orange, then a cream core.
  vec3 c = mix(vec3(0.282, 0.118, 0.078), vec3(0.725, 0.227, 0.071), smoothstep(0.0, 0.35, i));
  c = mix(c, vec3(1.0, 0.608, 0.271), smoothstep(0.3, 0.6, i));
  c = mix(c, vec3(1.0, 0.95, 0.9), smoothstep(0.6, 0.95, i) * (1.0 - uDim));
  float a = smoothstep(0.0, 0.25, i) * mix(1.0, 0.8, uDim);
  float f = uFlood * uFlood;
  c = mix(c * a, uBg, f);
  o = vec4(c, mix(a, 1.0, f));
}`;

// Warm star colours: mostly cream, some #ff9b45 and #f2613f.
const CREAM = [1, 0.97, 0.92];
const PALE = [0.957, 0.906, 0.882]; // #f4e7e1
const ORANGE = [1, 0.608, 0.271]; // #ff9b45
const EMBER = [0.949, 0.38, 0.247]; // #f2613f

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// `light` and `dark` are "cols,cells": each portrait's glyph density on a grid, one
// base-36 digit a cell.
function stars(count: number, light = "", dark = "") {
  const rand = rng(7);
  const rt = rng(11); // targets draw from their own stream so the sky layout never shifts
  const star = new Float32Array(count * 4);
  const color = new Float32Array(count * 3);
  const target = new Float32Array(count * 3);
  const ink = new Float32Array(count * 2);
  // Weighted picks of a glyph cell, jittered inside it.
  const sampler = (grid: string) => {
    const [cols, cells = ""] = grid.split(",");
    const d = [...cells].map((ch) => parseInt(ch, 36));
    const max = Math.max(1, ...d);
    let sum = 0;
    const cdf = d.map((x) => (sum += (x / max) ** 2));
    return () => {
      const r = rt() * sum;
      const i = Math.max(0, cdf.findIndex((x) => x >= r));
      return [((i % +cols) + rt()) / +cols, (Math.floor(i / +cols) + rt()) / (d.length / +cols)];
    };
  };
  const onLight = sampler(light);
  const onDark = sampler(dark);
  const face = light.length > 3 && dark.length > 3;
  // Each card gets a dotted outline, a title bar and lines of "text" on a character grid.
  const rows = Array.from({ length: 4 }, () => Array.from({ length: 11 }, () => 0.15 + rt() * 0.75));
  for (let i = 0; i < count; i++) {
    const big = rand() ** 7;
    star.set([rand(), rand() * Math.PI, 0.75 + 2.1 * big, rand()], i * 4);
    const hue = rand();
    const base =
      hue < 0.1
        ? EMBER
        : hue < 0.25
          ? ORANGE
          : CREAM.map((c, j) => c + (PALE[j] - c) * rand());
    const b = 0.3 + 0.7 * Math.max(rand() ** 2, big * 3);
    color.set(
      base.map((c) => c * Math.min(b, 1)),
      i * 3,
    );
    if (face && rt() < 0.4) {
      target.set([4, ...onDark()], i * 3);
      ink.set(onLight(), i * 2);
      continue;
    }
    const card = Math.floor(rt() * 4);
    const kind = rt();
    let u, v;
    if (kind < 0.4) {
      const t = rt() * 2;
      const side = rt() < 0.5;
      [u, v] = side ? [t % 1, t < 1 ? 0 : 1] : [t < 1 ? 0 : 1, t % 1];
    } else if (kind < 0.5) {
      [u, v] = [rt(), 0.06];
    } else {
      const row = Math.floor(rt() * 11);
      u = 0.06 + Math.round(rt() * rows[card][row] * 40) / 40;
      v = 0.16 + row * 0.075;
    }
    target.set([card, u, v], i * 3);
  }
  return { star, color, target, ink };
}

function compile(gl: WebGL2RenderingContext, vert: string, frag: string) {
  const prog = gl.createProgram()!;
  for (const [type, src] of [
    [gl.VERTEX_SHADER, vert],
    [gl.FRAGMENT_SHADER, frag],
  ] as const) {
    const sh = gl.createShader(type)!;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS))
      throw new Error(gl.getShaderInfoLog(sh) ?? "shader");
    gl.attachShader(prog, sh);
  }
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS))
    throw new Error(gl.getProgramInfoLog(prog) ?? "link");
  return prog;
}

/** Where the funnel stands, set by story.ts from the Work scroll. Rects are in canvas px. */
export type Funnel = {
  rise: number;
  suck: number;
  flood: number;
  build: number;
  cards: number;
  rects: number[]; // 4 cards then the face, each left, top, width, height
};

const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);

/**
 * Starts the sky on `canvas`; with `still` it paints one frame and redraws on resize only.
 * Returns a setter for the funnel, or null without WebGL2.
 */
export function startSky(canvas: HTMLCanvasElement, mask: HTMLElement, still: boolean) {
  const gl = canvas.getContext("webgl2", { antialias: false, premultipliedAlpha: true });
  if (!gl) return null;
  const prog = compile(gl, VERT, FRAG);
  const light = compile(gl, LIGHT_VERT, LIGHT_FRAG);
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);

  const count = innerWidth < 760 ? 1200 : 1600;
  const { star, color, target, ink } = stars(count, canvas.dataset.face, canvas.dataset.faceDark);
  const attr = (name: string, data: Float32Array, size: number, divisor: number) => {
    const loc = gl.getAttribLocation(prog, name);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(loc, divisor);
  };
  attr("aCorner", new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), 2, 0);
  attr("aStar", star, 4, 1);
  attr("aColor", color, 3, 1);
  attr("aTarget", target, 3, 1);
  attr("aInk", ink, 2, 1);
  const u = (p: WebGLProgram, name: string) => gl.getUniformLocation(p, name)!;
  const S = Object.fromEntries(
    ["uView", "uPivot", "uRange", "uMouse", "uMask", "uTime", "uOmega", "uTrail", "uThroat",
      "uCard", "uSuck", "uBuild", "uCards", "uInk", "uInkMix"].map((n) => [n, u(prog, n)]),
  );
  const L = Object.fromEntries(
    ["uView", "uDpr", "uRise", "uFlood", "uDim", "uBg"].map((n) => [n, u(light, n)]),
  );
  gl.useProgram(prog);
  gl.uniform1f(S.uOmega, 0.016); // rad/s: half a turn takes about three minutes
  gl.uniform1f(S.uTrail, 0.05);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); // premultiplied "over"
  gl.clearColor(0, 0, 0, 0);

  let funnel: Funnel = { rise: 0, suck: 0, flood: 0, build: 0, cards: 0, rects: Array(20).fill(0) };
  let mouse = [-1e4, -1e4];
  let drawn = "";
  const draw = (now: number) => {
    const dpr = Math.min(devicePixelRatio, 2);
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const f = funnel;
    const dark = document.documentElement.classList.contains("dark");
    // Once the cards stand on the flooded page nothing moves: skip identical frames.
    const settled = f.flood >= 1 && (f.cards >= 1 || f.build <= 0);
    const key = settled ? [w, h, dpr, dark, f.cards, f.build, ...f.rects].join() : "";
    if (settled && key === drawn) return;
    drawn = key;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      gl.viewport(0, 0, canvas.width, canvas.height);
    }
    gl.clear(gl.COLOR_BUFFER_BIT);

    if (f.rise > 0 || f.flood > 0) {
      gl.useProgram(light);
      gl.uniform2f(L.uView, w, h);
      gl.uniform1f(L.uDpr, canvas.width / w);
      gl.uniform1f(L.uRise, f.rise);
      gl.uniform1f(L.uFlood, f.flood);
      gl.uniform1f(L.uDim, dark ? 1 : 0);
      gl.uniform3fv(L.uBg, hex(dark ? "#0c0c0c" : "#f4e7e1"));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    // All stars are inside the funnel between the suck and the build.
    if (f.suck >= 1 && f.build <= 0) return;
    if (f.cards >= 1) return;

    gl.useProgram(prog);
    const c = canvas.getBoundingClientRect();
    const m = mask.getBoundingClientRect();
    gl.uniform2f(S.uView, w, h);
    gl.uniform2f(S.uPivot, w / 2, -0.2 * h);
    gl.uniform2f(S.uRange, 0.2 * h + 2, Math.hypot(w / 2, 1.2 * h) + 20);
    gl.uniform2f(S.uMouse, mouse[0], mouse[1]);
    gl.uniform4f(S.uMask, m.left - c.left, m.top - c.top, m.right - c.left, m.bottom - c.top);
    gl.uniform1f(S.uTime, now / 1000);
    gl.uniform2f(S.uThroat, w / 2, h * 1.04);
    gl.uniform4fv(S.uCard, f.rects);
    gl.uniform1f(S.uSuck, f.suck);
    gl.uniform1f(S.uBuild, f.build);
    gl.uniform1f(S.uCards, f.cards);
    gl.uniform3fv(S.uInk, hex("#b93a12"));
    gl.uniform1f(S.uInkMix, dark ? 0 : f.flood);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
  };

  const set = (f: Funnel) => {
    funnel = f;
  };
  if (still) {
    draw(40_000);
    addEventListener("resize", () => draw(40_000));
    return set;
  }

  let raf = 0;
  let visible = false;
  const frame = (now: number) => {
    draw(now + 40_000); // start mid-sky, not with every star at its first position
    raf = requestAnimationFrame(frame);
  };
  const run = () => {
    const on = visible && !document.hidden;
    if (on && !raf) raf = requestAnimationFrame(frame);
    if (!on && raf) raf = (cancelAnimationFrame(raf), 0);
  };
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    run();
  }).observe(canvas);
  document.addEventListener("visibilitychange", run);
  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    visible = false;
    run();
    canvas.classList.add("lost");
  });

  const about = mask.closest("section")!;
  about.addEventListener("pointermove", (e) => {
    const c = canvas.getBoundingClientRect();
    mouse = [e.clientX - c.left, e.clientY - c.top];
  });
  about.addEventListener("pointerleave", () => (mouse = [-1e4, -1e4]));
  return set;
}
