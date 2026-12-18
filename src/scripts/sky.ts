// Star-trail sky behind About me, and the rain into Work, in WebGL2.
// The sky turns clockwise around a pivot 20% of the viewport height above the
// top centre, like a long exposure: stars enter on the right, sweep down and
// leave on the left. Stars near the pointer brighten. In Work the sky stops and
// the stars fall straight down like rain, while the page colour washes down
// behind them (a CSS gradient on .sky-wrap): the ones above the four terminal
// cards and the ASCII portrait land on them as dots, the rest fall on past the
// bottom edge.

const VERT = `#version 300 es
in vec2 aCorner;
in vec4 aStar;   // area-uniform radius 0..1, start angle, size px, seed
in vec3 aColor;  // premultiplied by the star's own brightness
in vec3 aTarget; // where it lands: card 0..3, the face (4) or nowhere (5), then u, v (dark theme art)
in vec2 aInk;    // the face landing on the light page, in the light theme art
in vec3 aDrop;   // 1 if it comes in from above the top edge, then its x offset and height there
uniform vec2 uView, uPivot, uRange, uMouse;
uniform vec4 uMask;
uniform vec4 uCard[5];
uniform float uTime, uOmega, uTrail, uFall, uCards, uWash, uLight;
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
  float len = r * uTrail * (1.0 - min(uFall * 10.0, 1.0)); // the exposure ends as the sky stops
  float alpha = 1.0 - uCards;
  float size = aStar.z;
  float even = 0.0; // landed stars settle into even dots so the shapes read

  // Rain: each star lets go after its own delay and falls at its own pace. A landing
  // star eases onto its dot; face stars land where the glyphs of that theme's
  // portrait are (bright dots on the dark page, ink dots on the light one).
  float dur = 0.45 + 0.1 * fract(aStar.w * 7.3);
  float kf = clamp((uFall - aStar.w * 0.45) / dur, 0.0, 1.0);
  if (kf > 0.0) {
    bool lands = aTarget.x < 4.5;
    bool face = aTarget.x > 3.5 && lands;
    vec4 c = uCard[int(min(aTarget.x, 4.0))];
    vec2 end = lands ? c.xy + (face && uLight > 0.5 ? aInk : aTarget.yz) * c.zw
                     : vec2(head.x, uView.y + 40.0);
    vec2 start = aDrop.x > 0.5 ? vec2(end.x + aDrop.y, -aDrop.z) : head;
    float e = lands ? kf * kf * (3.0 - 2.0 * kf) : kf * kf;
    float de = (lands ? 6.0 * kf * (1.0 - kf) : 2.0 * kf) / dur;
    vec2 v = (end - start) * de;
    head = mix(start, end, e);
    // A streak stretched by the speed, back to a dot as it lands. Card stars then
    // settle into dashes: along the edges for the outline, flat for text rows.
    bool side = aTarget.y < 0.001 || aTarget.y > 0.999;
    bool edge = side || aTarget.z < 0.001 || aTarget.z > 0.999;
    vec2 rest = side ? vec2(0.0, 1.0) : vec2(1.0, 0.0);
    float settle = lands && !face ? smoothstep(0.85, 1.0, kf) : 0.0;
    tang = normalize(mix(normalize(v + vec2(0.0, 0.001)), rest, settle));
    len = min(length(v) * 0.04, 90.0) + settle * (edge ? 18.0 : 8.0);
    if (lands) {
      even = kf;
      size = mix(size, face ? 2.6 : 1.8, kf);
    } else {
      alpha *= 1.0 - smoothstep(0.5, 1.0, kf);
    }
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
  // Where the light page has washed in, stars take the ink colour or they would vanish.
  float washed = 1.0 - clamp((head.y / uView.y - 1.3 * uWash + 0.3) / 0.3, 0.0, 1.0);
  float lum = max(max(aColor.r, aColor.g), aColor.b);
  vec3 col = mix(aColor, aColor / lum, even);
  vColor = mix(col, uInk * mix(lum, 1.0, even), washed * uLight);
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

/** Where the rain stands, set by story.ts from the Work scroll. Rects are in canvas px. */
export type Rain = {
  fall: number; // 0 the sky turns, 1 every star has landed or fallen out
  wash: number; // the page colour washes down over the night, top first
  cards: number; // the real cards and portrait take over
  rects: number[]; // 4 cards then the face, each left, top, width, height
};

const OMEGA = 0.016; // rad/s: half a turn takes about three minutes
const DRIFT = 36; // px a raindrop may move sideways to reach its dot

const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);

/**
 * Starts the sky on `canvas`; with `still` it paints one frame and redraws on resize only.
 * Returns a setter for the rain, or null without WebGL2.
 */
export function startSky(canvas: HTMLCanvasElement, mask: HTMLElement, still: boolean) {
  const gl = canvas.getContext("webgl2", { antialias: false, premultipliedAlpha: true });
  if (!gl) return null;
  const prog = compile(gl, VERT, FRAG);
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);

  const count = innerWidth < 760 ? 1200 : 1600;
  const { star, color, target, ink } = stars(count, canvas.dataset.face, canvas.dataset.faceDark);
  const attr = (name: string, data: Float32Array, size: number, divisor: number) => {
    const loc = gl.getAttribLocation(prog, name);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(loc, divisor);
    return () => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
    };
  };
  // Per star: the dot it lands on (none until it rains) and where it drops in from.
  const lands = new Float32Array(count * 3).fill(5);
  const landsInk = new Float32Array(count * 2);
  const drop = new Float32Array(count * 3);
  attr("aCorner", new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), 2, 0);
  attr("aStar", star, 4, 1);
  attr("aColor", color, 3, 1);
  const upload = [attr("aTarget", lands, 3, 1), attr("aInk", landsInk, 2, 1), attr("aDrop", drop, 3, 1)];
  const u = (p: WebGLProgram, name: string) => gl.getUniformLocation(p, name)!;
  const S = Object.fromEntries(
    ["uView", "uPivot", "uRange", "uMouse", "uMask", "uTime", "uOmega", "uTrail", "uCard",
      "uFall", "uCards", "uInk", "uWash", "uLight"].map((n) => [n, u(prog, n)]),
  );
  gl.useProgram(prog);
  gl.uniform1f(S.uOmega, OMEGA);
  gl.uniform1f(S.uTrail, 0.05);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); // premultiplied "over"
  gl.clearColor(0, 0, 0, 0);

  let clock = 40; // sky seconds, from mid-sky; it stands still while the stars rain
  let last = 0;

  // Gives each landing dot the nearest free star above it within DRIFT px, so every
  // fall is close to vertical. A dot with none gets a star from off screen, dropped
  // in from above the top edge. Stars left over fall on past the bottom.
  const assign = (w: number, h: number, rects: number[], lightArt: boolean) => {
    const r0 = 0.2 * h + 2;
    const r1 = Math.hypot(w / 2, 1.2 * h) + 20;
    const xs = new Float32Array(count);
    const ys = new Float32Array(count);
    const sky: number[] = [];
    const spare: number[] = [];
    for (let i = 0; i < count; i++) {
      // Where the shader has it now: the same sums as the top of VERT.
      const r = Math.sqrt(r0 * r0 + (r1 * r1 - r0 * r0) * star[i * 4]);
      const th = (star[i * 4 + 1] + OMEGA * clock) % Math.PI;
      xs[i] = w / 2 + r * Math.cos(th);
      ys[i] = -0.2 * h + r * Math.sin(th);
      (xs[i] >= 0 && xs[i] <= w && ys[i] < h ? sky : spare).push(i);
    }
    sky.sort((a, b) => xs[a] - xs[b]);
    const taken = new Uint8Array(count);
    lands.fill(5);
    drop.fill(0);
    let next = 0;
    // Face and card dots take turns, so both shapes read when there are fewer stars than dots.
    const turn = [0, 0];
    const order = [...Array(count).keys()]
      .map((j) => [j, turn[+(target[j * 3] === 4)]++] as const)
      .sort((a, b) => a[1] - b[1])
      .map(([j]) => j);
    for (const j of order) {
      const k = target[j * 3];
      const [du, dv] = k === 4 && lightArt ? ink.subarray(j * 2) : target.subarray(j * 3 + 1);
      const x = rects[k * 4] + du * rects[k * 4 + 2];
      const y = rects[k * 4 + 1] + dv * rects[k * 4 + 3];
      let lo = 0;
      let hi = sky.length;
      while (lo < hi) {
        const m = (lo + hi) >> 1;
        if (xs[sky[m]] < x) lo = m + 1;
        else hi = m;
      }
      let best = -1;
      let gap = DRIFT;
      for (let a = lo - 1; a >= 0 && x - xs[sky[a]] < gap; a--) {
        if (!taken[sky[a]] && ys[sky[a]] < y - 20) {
          best = sky[a];
          gap = x - xs[best];
          break;
        }
      }
      for (let a = lo; a < sky.length && xs[sky[a]] - x < gap; a++) {
        if (!taken[sky[a]] && ys[sky[a]] < y - 20) {
          best = sky[a];
          break;
        }
      }
      if (best < 0 && next < spare.length) {
        best = spare[next++];
        drop.set([1, (Math.random() - 0.5) * 6, 20 + Math.random() * 0.6 * h], best * 3);
      }
      if (best < 0) continue;
      taken[best] = 1;
      lands.set(target.subarray(j * 3, j * 3 + 3), best * 3);
      landsInk.set(ink.subarray(j * 2, j * 2 + 2), best * 2);
    }
    for (const up of upload) up();
  };

  let rain: Rain = { fall: 0, wash: 0, cards: 0, rects: Array(20).fill(0) };
  let mouse = [-1e4, -1e4];
  let drawn = "";
  let matched = "";
  const draw = (now: number) => {
    const f = rain;
    if (f.fall <= 0) clock += Math.min(now - last, 100) / 1000;
    last = now;
    const dpr = Math.min(devicePixelRatio, 2);
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const dark = document.documentElement.classList.contains("dark");
    // While it rains the sky clock stands still: skip frames that would come out the same.
    const key = f.fall > 0 ? [w, h, dpr, dark, f.fall, f.wash, f.cards, ...mouse, ...f.rects].join() : "";
    if (key && key === drawn) return;
    drawn = key;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      gl.viewport(0, 0, canvas.width, canvas.height);
    }
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (f.cards >= 1) return;
    const want = f.fall > 0 ? [w, h, dark].join() : "";
    if (want !== matched) {
      matched = want;
      if (want) assign(w, h, f.rects, !dark);
    }

    gl.useProgram(prog);
    const c = canvas.getBoundingClientRect();
    const m = mask.getBoundingClientRect();
    gl.uniform2f(S.uView, w, h);
    gl.uniform2f(S.uPivot, w / 2, -0.2 * h);
    gl.uniform2f(S.uRange, 0.2 * h + 2, Math.hypot(w / 2, 1.2 * h) + 20);
    gl.uniform2f(S.uMouse, mouse[0], mouse[1]);
    gl.uniform4f(S.uMask, m.left - c.left, m.top - c.top, m.right - c.left, m.bottom - c.top);
    gl.uniform1f(S.uTime, clock);
    gl.uniform4fv(S.uCard, f.rects);
    gl.uniform1f(S.uFall, f.fall);
    gl.uniform1f(S.uCards, f.cards);
    gl.uniform1f(S.uWash, f.wash);
    gl.uniform1f(S.uLight, dark ? 0 : 1);
    gl.uniform3fv(S.uInk, hex("#b93a12"));
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
  };

  const set = (f: Rain) => {
    rain = f;
  };
  if (still) {
    draw(0);
    addEventListener("resize", () => draw(0));
    return set;
  }

  let raf = 0;
  let visible = false;
  const frame = (now: number) => {
    draw(now);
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
