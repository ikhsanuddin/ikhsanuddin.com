// Star-trail sky behind the About section: one instanced WebGL2 draw call.
// The sky turns clockwise around a pivot 20% of the viewport height above the
// top centre, like a long exposure: stars enter on the right, sweep down and
// leave on the left. Stars near the pointer brighten.

const VERT = `#version 300 es
in vec2 aCorner;
in vec4 aStar;  // area-uniform radius 0..1, start angle, size px, seed
in vec3 aColor; // premultiplied by the star's own brightness
uniform vec2 uView, uPivot, uRange, uMouse;
uniform vec4 uMask;
uniform float uTime, uOmega, uTrail;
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

  float near = 1.0 - smoothstep(0.0, 170.0, distance(head, uMouse));
  vec2 outside = max(max(uMask.xy - head, head - uMask.zw), 0.0);
  float inText = 1.0 - smoothstep(0.0, 80.0, length(outside));
  float tw = 0.72 + 0.28 * sin(uTime * (0.7 + aStar.w * 2.3) + aStar.w * 61.0);

  vSize = aStar.z * (1.0 + near * 0.6);
  vLen = r * uTrail;
  float s = vSize * 2.6;
  float along = mix(-vLen - s, s, aCorner.x * 0.5 + 0.5);
  vLocal = vec2(along, aCorner.y * s);
  float dawn = 1.0 - smoothstep(0.86, 1.0, head.y / uView.y); // melt into the dawn below
  vAlpha = (tw * mix(1.0, 0.22, inText) + near * 1.1) * dawn;
  vColor = aColor;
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
  float a = (exp(-d2) + 0.22 * exp(-d2 / 6.0) + 0.3 * k * k * exp(-t2)) * vAlpha;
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

function stars(count: number) {
  const rand = rng(7);
  const star = new Float32Array(count * 4);
  const color = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const big = rand() ** 7;
    star.set([rand(), rand() * Math.PI, 0.75 + 2.1 * big, rand()], i * 4);
    const pick = rand();
    const base =
      pick < 0.1
        ? EMBER
        : pick < 0.25
          ? ORANGE
          : CREAM.map((c, j) => c + (PALE[j] - c) * rand());
    const b = 0.3 + 0.7 * Math.max(rand() ** 2, big * 3);
    color.set(
      base.map((c) => c * Math.min(b, 1)),
      i * 3,
    );
  }
  return { star, color };
}

function compile(gl: WebGL2RenderingContext) {
  const prog = gl.createProgram()!;
  for (const [type, src] of [
    [gl.VERTEX_SHADER, VERT],
    [gl.FRAGMENT_SHADER, FRAG],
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

/** Starts the sky on `canvas`; with `still` it paints one frame and redraws on resize only. */
export function startSky(canvas: HTMLCanvasElement, mask: HTMLElement, still: boolean) {
  const gl = canvas.getContext("webgl2", { antialias: false, premultipliedAlpha: true });
  if (!gl) return false;
  const prog = compile(gl);
  gl.useProgram(prog);

  const count = innerWidth < 760 ? 1200 : 1600;
  const { star, color } = stars(count);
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
  const u = (name: string) => gl.getUniformLocation(prog, name);
  const [uView, uPivot, uRange, uMouse, uMask, uTime, uOmega, uTrail] = [
    "uView", "uPivot", "uRange", "uMouse", "uMask", "uTime", "uOmega", "uTrail",
  ].map(u);
  gl.uniform1f(uOmega, 0.016); // rad/s: half a turn takes about three minutes
  gl.uniform1f(uTrail, 0.05);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE);
  gl.clearColor(0, 0, 0, 0);

  let mouse = [-1e4, -1e4];
  const draw = (now: number) => {
    const dpr = Math.min(devicePixelRatio, 2);
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      gl.viewport(0, 0, canvas.width, canvas.height);
    }
    const c = canvas.getBoundingClientRect();
    const m = mask.getBoundingClientRect();
    gl.uniform2f(uView, w, h);
    gl.uniform2f(uPivot, w / 2, -0.2 * h);
    gl.uniform2f(uRange, 0.2 * h + 2, Math.hypot(w / 2, 1.2 * h) + 20);
    gl.uniform2f(uMouse, mouse[0], mouse[1]);
    gl.uniform4f(uMask, m.left - c.left, m.top - c.top, m.right - c.left, m.bottom - c.top);
    gl.uniform1f(uTime, now / 1000);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
  };

  if (still) {
    draw(40_000);
    addEventListener("resize", () => draw(40_000));
    return true;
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

  const section = canvas.parentElement!;
  section.addEventListener("pointermove", (e) => {
    const c = canvas.getBoundingClientRect();
    mouse = [e.clientX - c.left, e.clientY - c.top];
  });
  section.addEventListener("pointerleave", () => (mouse = [-1e4, -1e4]));
  return true;
}
