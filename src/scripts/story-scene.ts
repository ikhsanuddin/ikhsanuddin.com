// WebGL layer of the homepage scroll story: prompt glyphs -> funnel -> four
// candidate cards -> one picked -> blueprint canvas with 1,366 markers.
// Loaded with a dynamic import from index.astro, never under reduced motion.
// Everything is a pure function of scroll progress, so scrolling back up
// replays the story in reverse. One rAF loop, paused when the story is
// offscreen or the tab is hidden.

import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Points,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderer,
} from "three";
import {
  CARD_COUNT,
  CARD_H,
  CARD_W,
  MARKER_COUNT,
  PICKED,
  PROMPT,
  SHEET_H,
  SHEET_W,
  TILES_X,
  TILES_Y,
  cardRows,
  drawSheet,
  markers,
  tileOrder,
} from "./story-data";

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const win = (a: number, b: number, x: number) => clamp01((x - a) / (b - a));
const ease = (t: number) => t * t * (3 - 2 * t);
const rgb = (hex: string) => {
  const n = parseInt(hex.trim().slice(1), 16);
  return new Vector3(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};

const NAVY = rgb("#0a1838");
const PALE = rgb("#dce6ff");
const BLUE = rgb("#3a5bff");
const AMBER = rgb("#ff9b45");
const LINE = rgb("#96c8ff");
const OFF = new Vector4(-1e4, -1e4, -1e4, -1e4);

// ---------------------------------------------------------------- shaders

const GLSL_UTIL = /* glsl */ `
  float win(float a, float b, float x) { return clamp((x - a) / (b - a), 0.0, 1.0); }
  float ease(float t) { return t * t * (3.0 - 2.0 * t); }
`;

const bgMaterial = new ShaderMaterial({
  depthTest: false,
  depthWrite: false,
  uniforms: {
    uView: { value: new Vector2() },
    uMouse: { value: new Vector2() },
    uMouseOn: { value: 0 },
    uDark: { value: 0 },
    uFunnel: { value: 0 },
    uGrid: { value: 0 },
    uPaper: { value: new Vector3() },
    uNavy: { value: NAVY },
    uBlue: { value: BLUE },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform vec2 uView, uMouse;
    uniform float uMouseOn, uDark, uFunnel, uGrid;
    uniform vec3 uPaper, uNavy, uBlue;
    varying vec2 vUv;
    void main() {
      vec2 q = (vUv - 0.5) * uView;
      // A V of light whose tip sits at the bottom edge.
      float halfW = mix(14.0, uView.x * 0.34, pow(vUv.y, 1.35));
      float beam = exp(-pow(abs(q.x) / halfW, 2.0) * 1.5);
      // Night rises from the bottom corners first; the inside of the V stays lit longest.
      float dk = clamp(uDark * 1.9 - vUv.y * 0.9 - beam * 0.7 * (1.0 - uDark), 0.0, 1.0);
      vec3 col = mix(uPaper, uNavy, smoothstep(0.0, 1.0, dk));
      float light = beam * uFunnel * smoothstep(0.15, 0.95, dk);
      col = mix(col, uBlue, light * 0.92);
      col += vec3(0.5, 0.62, 1.0) * pow(beam, 10.0) * light * 0.4;
      vec2 m = q - uMouse;
      col = mix(col, uBlue, exp(-dot(m, m) / 45000.0) * uMouseOn * 0.16);
      vec2 g = abs(fract(q / 40.0 + 0.5) - 0.5) * 40.0;
      col = mix(col, vec3(0.56, 0.7, 1.0), (1.0 - smoothstep(0.0, 1.0, min(g.x, g.y))) * uGrid * 0.07);
      gl_FragColor = vec4(col, 1.0);
    }
  `,
});

const glyphMaterial = new ShaderMaterial({
  transparent: true,
  depthTest: false,
  depthWrite: false,
  uniforms: {
    uP: { value: 0 },
    uTime: { value: 0 },
    uDark: { value: 0 },
    uMouse: { value: new Vector2() },
    uMouseOn: { value: 0 },
    uDpr: { value: 1 },
    uView: { value: new Vector2() },
    uFieldSize: { value: 12 },
    uCardSize: { value: 14 },
    uPick: { value: PICKED },
    uPickFrom: { value: new Vector2() },
    uPickTo: { value: new Vector2() },
    uCardBox: { value: new Vector2(1, 1) },
    uMask: { value: OFF.clone() },
    uSheet: { value: new Vector4() },
    uInk: { value: new Vector3() },
    uPale: { value: PALE },
    uBlue: { value: BLUE },
    uAmber: { value: AMBER },
    uAtlas: { value: null as CanvasTexture | null },
    uAtlasGrid: { value: new Vector2(16, 1) },
  },
  vertexShader: /* glsl */ `
    attribute vec2 aTarget, aGlyph, aDust;
    attribute float aCard, aSeed;
    uniform float uP, uTime, uDark, uMouseOn, uDpr, uFieldSize, uCardSize, uPick;
    uniform vec2 uMouse, uView, uPickFrom, uPickTo, uCardBox;
    uniform vec4 uMask, uSheet;
    uniform vec3 uInk, uPale, uBlue, uAmber;
    varying float vGlyph, vAlpha;
    varying vec3 vColor;
    ${GLSL_UTIL}
    void main() {
      vec2 home = position.xy;
      float yN = clamp(home.y / uView.y + 0.5, 0.0, 1.0);
      // Pour: the bottom rows go first.
      float s0 = 0.03 + yN * 0.1 + aSeed * 0.025;
      float t = win(s0, s0 + 0.09, uP);
      float te = ease(t);

      vec2 pos = home + vec2(sin(uTime * 0.7 + aSeed * 40.0), cos(uTime * 0.6 + aSeed * 31.0)) * 1.2;
      vec2 d = pos - uMouse;
      float dist = length(d);
      float near = uMouseOn * smoothstep(170.0, 0.0, dist) * (1.0 - t);
      pos += d / max(dist, 1.0) * near * near * 38.0;

      // Behind the headline column the field thins to about one glyph in five
      // and fades, with a soft edge; the open side and the cursor stay lively.
      vec2 outside = max(max(uMask.xy - home, home - uMask.zw), 0.0);
      float inText = 1.0 - smoothstep(0.0, 90.0, length(outside));
      float alpha = mix(0.2, 0.06 * step(aSeed, 0.22), inText) + near * mix(0.7, 0.3, inText);
      vec3 color = mix(mix(uInk, uPale, uDark), uBlue, near);
      float glyph = aGlyph.x;
      float size = uFieldSize;

      if (aCard > -0.5) {
        // Fall through the middle of the funnel into a card slot.
        pos = mix(pos, aTarget, te);
        pos.x *= 1.0 - 0.7 * sin(3.14159 * t);
        glyph = t > 0.8 ? aGlyph.y : aGlyph.x;
        size = mix(uFieldSize, uCardSize, te);
        alpha = mix(alpha, 0.9, te);
        color = mix(color, uPale, te);
        if (abs(aCard - uPick) < 0.5) {
          color = mix(color, uAmber, win(0.3, 0.34, uP));
          float mv = ease(win(0.4, 0.48, uP));
          float sc = 1.0 + 0.25 * mv;
          pos = mix(uPickFrom, uPickTo, mv) + (pos - uPickFrom) * sc;
          size *= sc;
          vec2 rel = (aTarget - uPickFrom) / uCardBox;
          pos = mix(pos, uSheet.xy + rel * uSheet.zw, ease(win(0.48, 0.56, uP)));
          alpha *= 1.0 - win(0.52, 0.6, uP);
        } else {
          // The options that lose dissolve back into prompt glyphs.
          float k = win(0.33 + aSeed * 0.05, 0.41 + aSeed * 0.05, uP);
          pos += vec2((aSeed - 0.5) * 180.0 + sin(uTime + aSeed * 20.0) * 10.0 * k, 40.0 + aSeed * 240.0) * ease(k);
          glyph = k > 0.2 ? aGlyph.x : glyph;
          alpha *= 1.0 - k;
        }
      } else if (t < 1.0) {
        pos.y -= uView.y * 1.3 * t * t;
        pos.x *= 1.0 - 0.85 * te;
        alpha *= 1.0 - win(0.55, 1.0, t);
        color = mix(color, uPale, te);
      } else {
        // Leftover glyphs become slow dust in the dark.
        pos = vec2(aDust.x, mod(aDust.y + uView.y * 0.5 + uTime * (5.0 + aSeed * 9.0), uView.y) - uView.y * 0.5);
        alpha = win(0.25, 0.38, uP) * 0.12 * step(aSeed, 0.35);
        color = uPale;
        size = uCardSize * 0.8;
      }
      vGlyph = glyph;
      vAlpha = alpha;
      vColor = color;
      gl_PointSize = size * uDpr;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 0.0, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D uAtlas;
    uniform vec2 uAtlasGrid;
    varying float vGlyph, vAlpha;
    varying vec3 vColor;
    void main() {
      float row = floor((vGlyph + 0.5) / uAtlasGrid.x);
      vec2 cell = vec2(vGlyph - row * uAtlasGrid.x, row);
      float a = texture2D(uAtlas, (cell + gl_PointCoord) / uAtlasGrid).a * vAlpha;
      if (a < 0.01) discard;
      gl_FragColor = vec4(vColor, a);
    }
  `,
});

// Center-out tile timing; matches tileOrder() in story-data.ts (x0.75).
const sheetMaterial = new ShaderMaterial({
  transparent: true,
  depthTest: false,
  depthWrite: false,
  uniforms: {
    uMap: { value: null as CanvasTexture | null },
    uReveal: { value: 0 },
    uAlpha: { value: 1 },
    uPx: { value: new Vector2(1, 1) },
    uQuery: { value: OFF.clone() },
    uLine: { value: LINE },
    uAmber: { value: AMBER },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D uMap;
    uniform float uReveal, uAlpha;
    uniform vec2 uPx;
    uniform vec4 uQuery;
    uniform vec3 uLine, uAmber;
    varying vec2 vUv;
    void main() {
      vec2 tiles = vec2(${TILES_X.toFixed(1)}, ${TILES_Y.toFixed(1)});
      vec2 c = (floor(vUv * tiles) + 0.5) / tiles - 0.5;
      float o = length(c * vec2(1.0, 0.64)) / 0.56 * 0.75;
      float a = clamp((uReveal - o) / 0.06, 0.0, 1.0);
      if (a <= 0.0) discard;
      // Tiles arrive blurry (a coarse mip level) and sharpen: tiled rendering with LOD.
      float crisp = clamp((uReveal - o - 0.05) / 0.12, 0.0, 1.0);
      vec3 col = texture2D(uMap, vUv, (1.0 - crisp) * 4.5).rgb;
      vec2 f = fract(vUv * tiles) * uPx / tiles;
      vec2 fe = min(f, uPx / tiles - f);
      col = mix(col, uLine, (1.0 - step(1.0, min(fe.x, fe.y))) * (1.0 - crisp) * 0.8);
      // The grid cells the hover lookup just searched.
      vec2 su = vec2(vUv.x * ${SHEET_W.toFixed(1)}, (1.0 - vUv.y) * ${SHEET_H.toFixed(1)});
      vec2 qd = min(su - uQuery.xy, uQuery.zw - su);
      float inside = step(0.0, min(qd.x, qd.y));
      float edge = inside * (1.0 - step(${SHEET_W.toFixed(1)} / uPx.x * 1.2, min(qd.x, qd.y)));
      col = mix(col, uAmber, edge * 0.9 + inside * 0.07);
      gl_FragColor = vec4(col, a * uAlpha);
    }
  `,
});

const markerMaterial = new ShaderMaterial({
  transparent: true,
  depthTest: false,
  depthWrite: false,
  uniforms: {
    uSheet: { value: new Vector4() },
    uQuery: { value: OFF.clone() },
    uReveal: { value: 0 },
    uHover: { value: -1 },
    uSize: { value: 6 },
    uAlpha: { value: 1 },
    uLine: { value: LINE },
    uAmber: { value: AMBER },
  },
  vertexShader: /* glsl */ `
    attribute vec2 aPos;
    attribute float aKind, aIndex, aOrder;
    uniform vec4 uSheet, uQuery;
    uniform float uReveal, uHover, uSize;
    varying vec2 vP;
    varying float vKind, vHover, vInQ, vVis;
    void main() {
      vec2 rel = aPos / vec2(${SHEET_W.toFixed(1)}, ${SHEET_H.toFixed(1)}) - 0.5;
      vec2 c = uSheet.xy + vec2(rel.x, -rel.y) * uSheet.zw;
      vHover = 1.0 - step(0.5, abs(aIndex - uHover));
      vInQ = step(uQuery.x, aPos.x) * step(aPos.x, uQuery.z) * step(uQuery.y, aPos.y) * step(aPos.y, uQuery.w);
      vVis = clamp((uReveal - aOrder * 0.75 - 0.12) / 0.12, 0.0, 1.0);
      vKind = aKind;
      vP = position.xy;
      float s = uSize * (1.0 + vHover * 2.2) * mix(2.5, 1.0, vVis);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(c + position.xy * s, 0.0, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform float uAlpha;
    uniform vec3 uLine, uAmber;
    varying vec2 vP;
    varying float vKind, vHover, vInQ, vVis;
    void main() {
      float d = vKind < 0.5 ? length(vP) - 0.3
        : vKind < 1.5 ? (abs(vP.x) + abs(vP.y)) * 0.75 - 0.3
        : abs(max(abs(vP.x), abs(vP.y)) - 0.3) - 0.07;
      float shape = 1.0 - smoothstep(0.0, 0.08, d);
      float ring = vHover * (1.0 - smoothstep(0.0, 0.06, abs(length(vP) - 0.44)));
      float a = max(shape, ring) * vVis * uAlpha * mix(0.75, 1.0, max(vInQ, vHover));
      if (a < 0.01) discard;
      vec3 col = mix(mix(uLine, vec3(1.0), vInQ * 0.7), uAmber, vHover);
      gl_FragColor = vec4(col, a);
    }
  `,
});

// ---------------------------------------------------------------- glyphs

const CHARS = [
  ...new Set([...PROMPT, ...Array.from({ length: CARD_COUNT }, (_, i) => cardRows(i).join("")).join("")]),
];
const GLYPH = new Map(CHARS.map((c, i) => [c, i]));

function makeAtlas(): CanvasTexture {
  const cell = 64;
  const cols = 16;
  const c = document.createElement("canvas");
  c.width = cols * cell;
  c.height = Math.ceil(CHARS.length / cols) * cell;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  // 1 em per cell: box-drawing lines then meet their neighbours in the cards.
  ctx.font = `500 ${cell}px ui-monospace, "SF Mono", Menlo, Consolas, "DejaVu Sans Mono", monospace`;
  CHARS.forEach((ch, i) => ctx.fillText(ch, (i % cols + 0.5) * cell, (Math.floor(i / cols) + 0.5) * cell));
  const tex = new CanvasTexture(c);
  tex.flipY = false;
  glyphMaterial.uniforms.uAtlasGrid.value.set(cols, c.height / cell);
  return tex;
}

type Layout = ReturnType<typeof layoutFor>;

function layoutFor(w: number, h: number) {
  const mobile = w < 760;
  const fieldSize = mobile ? 11 : Math.min(14, Math.max(11, w / 105));
  const cols = mobile ? 2 : 4;
  const gap = mobile ? 12 : 32;
  const cardSize = Math.min(16, (w * (mobile ? 0.92 : 0.88) - gap * (cols - 1)) / (cols * CARD_W * 0.6));
  const cardW = CARD_W * cardSize * 0.6;
  const cardH = CARD_H * cardSize;
  const rows = CARD_COUNT / cols;
  const gridCy = mobile ? -h * 0.23 : -h * 0.18;
  const cards = Array.from({ length: CARD_COUNT }, (_, i) => {
    const c = i % cols;
    const r = Math.floor(i / cols);
    return new Vector2(
      (c - (cols - 1) / 2) * (cardW + gap),
      gridCy - (r - (rows - 1) / 2) * (cardH + gap),
    );
  });
  // Desktop: between the copy column (6vw + min(30rem, 32vw)) and the rail.
  const textRight = w * 0.06 + Math.min(480, w * 0.32) + 40;
  const sheetW = mobile ? w - 24 : Math.min(w - 150 - textRight, (h * 0.78 * SHEET_W) / SHEET_H);
  const sheetH = (sheetW * SHEET_H) / SHEET_W;
  const sheet = mobile
    ? new Vector2(0, -h * 0.36 + sheetH / 2) // phone: low on screen, the copy scrolls past above it
    : new Vector2(w / 2 - 150 - sheetW / 2, -h * 0.03);
  return { w, h, mobile, fieldSize, cardSize, cardW, cardH, cards, sheet, sheetW, sheetH };
}

function buildGlyphs(L: Layout): BufferGeometry {
  // The prompt, char-wrapped across the whole viewport.
  const pitchX = L.fieldSize * 0.6;
  const pitchY = L.fieldSize * 1.5;
  const cols = Math.ceil(L.w / pitchX);
  const rows = Math.ceil(L.h / pitchY);
  const field: { x: number; y: number; g: number }[] = [];
  for (let r = 0, k = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++, k++) {
      const ch = PROMPT[k % PROMPT.length];
      if (ch !== " ") {
        field.push({ x: -L.w / 2 + (c + 0.5) * pitchX, y: L.h / 2 - (r + 0.5) * pitchY, g: GLYPH.get(ch)! });
      }
    }
  }

  const slots: { x: number; y: number; g: number; card: number }[] = [];
  L.cards.forEach((center, i) => {
    cardRows(i).forEach((row, r) => {
      [...row].forEach((ch, c) => {
        if (ch === " ") return;
        slots.push({
          x: center.x + (c + 0.5 - CARD_W / 2) * L.cardSize * 0.6,
          y: center.y + (CARD_H / 2 - r - 0.5) * L.cardSize,
          g: GLYPH.get(ch)!,
          card: i,
        });
      });
    });
  });
  slots.sort((a, b) => b.y - a.y);

  // Card glyphs come from above the cards so every one of them falls.
  const top = slots[0].y;
  let pool = field.map((_, i) => i).filter((i) => field[i].y > top + 8);
  if (pool.length < slots.length) pool = field.map((_, i) => i);
  pool.sort((a, b) => field[b].y - field[a].y);
  const slotOf = new Int32Array(field.length).fill(-1);
  slots.forEach((_, s) => {
    slotOf[pool[Math.floor((s * pool.length) / slots.length)]] = s;
  });

  const n = field.length;
  const position = new Float32Array(n * 3);
  const target = new Float32Array(n * 2);
  const glyph = new Float32Array(n * 2);
  const dust = new Float32Array(n * 2);
  const card = new Float32Array(n);
  const seed = new Float32Array(n);
  field.forEach((f, i) => {
    const s = slots[slotOf[i]];
    position[i * 3] = f.x;
    position[i * 3 + 1] = f.y;
    target[i * 2] = s ? s.x : 0;
    target[i * 2 + 1] = s ? s.y : 0;
    glyph[i * 2] = f.g;
    glyph[i * 2 + 1] = s ? s.g : f.g;
    dust[i * 2] = (Math.random() - 0.5) * L.w;
    dust[i * 2 + 1] = (Math.random() - 0.5) * L.h;
    card[i] = s ? s.card : -1;
    seed[i] = Math.random();
  });
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(position, 3));
  geo.setAttribute("aTarget", new BufferAttribute(target, 2));
  geo.setAttribute("aGlyph", new BufferAttribute(glyph, 2));
  geo.setAttribute("aDust", new BufferAttribute(dust, 2));
  geo.setAttribute("aCard", new BufferAttribute(card, 1));
  geo.setAttribute("aSeed", new BufferAttribute(seed, 1));
  return geo;
}

function buildMarkers(): InstancedBufferGeometry {
  const quad = new PlaneGeometry(1, 1);
  const geo = new InstancedBufferGeometry();
  geo.index = quad.index;
  geo.setAttribute("position", quad.getAttribute("position"));
  geo.instanceCount = MARKER_COUNT;
  const pos = new Float32Array(MARKER_COUNT * 2);
  const kind = new Float32Array(MARKER_COUNT);
  const index = new Float32Array(MARKER_COUNT);
  const order = new Float32Array(MARKER_COUNT);
  markers.forEach((m, i) => {
    pos[i * 2] = m.x;
    pos[i * 2 + 1] = m.y;
    kind[i] = m.kind;
    index[i] = i;
    order[i] = tileOrder(m.x, m.y);
  });
  geo.setAttribute("aPos", new InstancedBufferAttribute(pos, 2));
  geo.setAttribute("aKind", new InstancedBufferAttribute(kind, 1));
  geo.setAttribute("aIndex", new InstancedBufferAttribute(index, 1));
  geo.setAttribute("aOrder", new InstancedBufferAttribute(order, 1));
  return geo;
}

// ---------------------------------------------------------- spatial index

// Uniform grid over the sheet: a hover checks a few cells, not 1,366 markers.
const CELL = 25;
const GX = Math.ceil(SHEET_W / CELL);
const GY = Math.ceil(SHEET_H / CELL);
const cellStart = new Int32Array(GX * GY + 1);
const cellItems = new Int32Array(MARKER_COUNT);
{
  const cellOf = (i: number) =>
    Math.min(GY - 1, Math.floor(markers[i].y / CELL)) * GX + Math.min(GX - 1, Math.floor(markers[i].x / CELL));
  markers.forEach((_, i) => cellStart[cellOf(i) + 1]++);
  for (let g = 0; g < GX * GY; g++) cellStart[g + 1] += cellStart[g];
  const fill = cellStart.slice(0, -1);
  markers.forEach((_, i) => (cellItems[fill[cellOf(i)]++] = i));
}

/** Exact nearest marker to (x, y) in sheet units, or null when none is close. */
export function nearestMarker(x: number, y: number) {
  const cx = Math.floor(x / CELL);
  const cy = Math.floor(y / CELL);
  for (let r = 1; r <= 4; r++) {
    let best = -1;
    let bestD = Infinity;
    let checked = 0;
    for (let gy = Math.max(0, cy - r); gy <= Math.min(GY - 1, cy + r); gy++) {
      for (let gx = Math.max(0, cx - r); gx <= Math.min(GX - 1, cx + r); gx++) {
        const g = gy * GX + gx;
        for (let k = cellStart[g]; k < cellStart[g + 1]; k++) {
          const m = markers[cellItems[k]];
          const d = (m.x - x) ** 2 + (m.y - y) ** 2;
          checked++;
          if (d < bestD) {
            bestD = d;
            best = cellItems[k];
          }
        }
      }
    }
    // Anything outside the searched square is at least r cells away.
    if (best >= 0 && Math.sqrt(bestD) <= r * CELL) {
      return { index: best, checked, rect: [(cx - r) * CELL, (cy - r) * CELL, (cx + r + 1) * CELL, (cy + r + 1) * CELL] };
    }
  }
  return null;
}

if (import.meta.env.DEV) {
  for (let i = 0; i < 300; i++) {
    const x = Math.random() * SHEET_W;
    const y = Math.random() * SHEET_H;
    const hit = nearestMarker(x, y);
    if (!hit) continue;
    const dist = (j: number) => Math.hypot(markers[j].x - x, markers[j].y - y);
    const brute = Math.min(...markers.map((_, j) => dist(j)));
    console.assert(Math.abs(dist(hit.index) - brute) < 1e-9, "nearestMarker disagrees with a full scan", x, y);
  }
}

// ------------------------------------------------------------------ story

/** Starts the WebGL story inside `root`. Returns false when WebGL is unavailable. */
export function startStory(root: HTMLElement): boolean {
  const stage = root.querySelector<HTMLElement>(".story-stage")!;
  const canvas = stage.querySelector("canvas")!;
  const probe = stage.querySelector<HTMLElement>(".story-probe")!;
  const rail = stage.querySelector<HTMLElement>(".story-rail")!;
  const headline = root.querySelector<HTMLElement>(".beat-prompt .beat-body")!;

  let renderer: WebGLRenderer;
  try {
    renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
  } catch {
    return false;
  }
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(dpr);

  const scene = new Scene();
  const camera = new OrthographicCamera(-1, 1, 1, -1, -10, 10);

  const bg = new Mesh(new PlaneGeometry(2, 2), bgMaterial);
  const glyphs = new Points(new BufferGeometry(), glyphMaterial);
  const sheetTex = new CanvasTexture(document.createElement("canvas"));
  const sheet = new Mesh(new PlaneGeometry(1, 1), sheetMaterial);
  const marks = new Mesh(buildMarkers(), markerMaterial);
  [bg, glyphs, sheet, marks].forEach((o, i) => {
    o.frustumCulled = false;
    o.renderOrder = i;
    scene.add(o);
  });
  glyphMaterial.uniforms.uAtlas.value = makeAtlas();
  glyphMaterial.uniforms.uDpr.value = dpr;

  // Sheet texture drawn once per size class (it only changes on big resizes).
  const paintSheet = (px: number) => {
    const scale = Math.min(2048, px * dpr) / SHEET_W;
    const c = sheetTex.image as HTMLCanvasElement;
    if (Math.abs(c.width - SHEET_W * scale) < 64) return;
    c.width = SHEET_W * scale;
    c.height = SHEET_H * scale;
    drawSheet(c.getContext("2d")!, scale);
    sheetTex.dispose();
    sheetTex.needsUpdate = true;
    sheetMaterial.uniforms.uMap.value = sheetTex;
  };

  const readTheme = () => {
    const css = getComputedStyle(root);
    bgMaterial.uniforms.uPaper.value = rgb(css.getPropertyValue("--paper"));
    glyphMaterial.uniforms.uInk.value = rgb(css.getPropertyValue("--ink"));
  };
  readTheme();
  const themeWatch = new MutationObserver(readTheme);
  themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

  let L: Layout | null = null;
  const resize = () => {
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    if (!w || !h || (L && L.w === w && L.h === h)) return;
    L = layoutFor(w, h);
    renderer.setSize(w, h, false);
    Object.assign(camera, { left: -w / 2, right: w / 2, top: h / 2, bottom: -h / 2 });
    camera.updateProjectionMatrix();
    glyphs.geometry.dispose();
    glyphs.geometry = buildGlyphs(L);
    paintSheet(L.sheetW);
    const g = glyphMaterial.uniforms;
    g.uView.value.set(w, h);
    g.uFieldSize.value = L.fieldSize;
    g.uCardSize.value = L.cardSize;
    g.uPickFrom.value.copy(L.cards[PICKED]);
    g.uPickTo.value.copy(L.sheet);
    g.uCardBox.value.set(L.cardW, L.cardH);
    g.uSheet.value.set(L.sheet.x, L.sheet.y, L.sheetW, L.sheetH);
    bgMaterial.uniforms.uView.value.set(w, h);
    markerMaterial.uniforms.uSize.value = Math.max(5, (L.sheetW / SHEET_W) * 8);
  };

  // Pointer, in scene coordinates (origin at the stage center, y up).
  const pointer = { x: 0, y: 0, on: false, seen: false };
  const mouse = new Vector2();
  let mouseOn = 0;
  const onPointer = (e: PointerEvent) => {
    const r = stage.getBoundingClientRect();
    pointer.x = e.clientX - r.left - r.width / 2;
    pointer.y = r.height / 2 - (e.clientY - r.top);
    pointer.on = true;
    if (!pointer.seen) mouse.set(pointer.x, pointer.y);
    pointer.seen = true;
  };
  const onLeave = () => (pointer.on = false);
  addEventListener("pointermove", onPointer, { passive: true });
  addEventListener("pointerdown", onPointer, { passive: true });
  document.documentElement.addEventListener("pointerleave", onLeave);

  let p = -1;
  let hovered = -2;
  let railLast = "";
  let last = performance.now();
  let raf = 0;
  let visible = true;

  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    resize();
    if (!L) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;

    const box = root.getBoundingClientRect();
    const target = clamp01(-box.top / Math.max(1, box.height - innerHeight));
    p = p < 0 ? target : p + (target - p) * (1 - Math.exp(-dt * 12));
    if (Math.abs(target - p) < 1e-4) p = target;

    mouse.lerp(pointer, 1 - Math.exp(-dt * 16));
    mouseOn += ((pointer.on ? 1 : 0) - mouseOn) * (1 - Math.exp(-dt * (pointer.on ? 7 : 3.5)));

    const dark = ease(win(0.05, 0.24, p));
    const ship = ease(win(0.8, 0.95, p));
    const reveal = win(0.5, 0.68, p);
    const hb = headline.getBoundingClientRect();
    const sr = stage.getBoundingClientRect();

    const g = glyphMaterial.uniforms;
    g.uP.value = p;
    g.uTime.value = now / 1000;
    g.uDark.value = dark;
    g.uMouse.value.copy(mouse);
    g.uMouseOn.value = mouseOn;
    g.uMask.value.set(
      hb.left - sr.left - L.w / 2,
      L.h / 2 - (hb.bottom - sr.top),
      hb.right - sr.left - L.w / 2,
      L.h / 2 - (hb.top - sr.top),
    );

    const b = bgMaterial.uniforms;
    b.uMouse.value.copy(mouse);
    b.uMouseOn.value = mouseOn * (1 - win(0.5, 0.6, p));
    b.uDark.value = dark;
    b.uFunnel.value = win(0.02, 0.1, p) * (1 - win(0.4, 0.52, p));
    b.uGrid.value = win(0.5, 0.62, p);

    // The sheet settles back and dims for the hand-off.
    const sc = 1 - 0.12 * ship;
    const sw = L.sheetW * sc;
    const sh = L.sheetH * sc;
    const sx = L.sheet.x + (L.mobile ? 0 : L.sheetW * 0.06 * ship);
    const sy = L.sheet.y;
    sheet.position.set(sx, sy, 0);
    sheet.scale.set(sw, sh, 1);
    sheet.visible = reveal > 0;
    marks.visible = reveal > 0;
    const s = sheetMaterial.uniforms;
    s.uReveal.value = reveal;
    s.uAlpha.value = 1 - 0.5 * ship;
    s.uPx.value.set(sw, sh);
    const m = markerMaterial.uniforms;
    m.uSheet.value.set(sx, sy, sw, sh);
    m.uReveal.value = reveal;
    m.uAlpha.value = 1 - 0.4 * ship;

    // Hover: nearest marker through the grid index.
    let hit: ReturnType<typeof nearestMarker> = null;
    if (pointer.on && reveal > 0.95 && p < 0.9) {
      const ux = ((pointer.x - sx) / sw + 0.5) * SHEET_W;
      const uy = (0.5 - (pointer.y - sy) / sh) * SHEET_H;
      if (ux > -10 && uy > -10 && ux < SHEET_W + 10 && uy < SHEET_H + 10) hit = nearestMarker(ux, uy);
    }
    const id = hit ? hit.index : -1;
    m.uHover.value = id;
    if (hit) {
      m.uQuery.value.set(hit.rect[0], hit.rect[1], hit.rect[2], hit.rect[3]);
      const mk = markers[hit.index];
      const px = L.w / 2 + sx + (mk.x / SHEET_W - 0.5) * sw;
      const py = L.h / 2 - sy + (mk.y / SHEET_H - 0.5) * sh;
      probe.style.translate = `${Math.round(px + 16)}px ${Math.round(py - 30)}px`;
      if (id !== hovered) {
        probe.textContent = `#${String(id + 1).padStart(4, "0")}  ${hit.checked} of 1,366 checked`;
      }
    } else {
      m.uQuery.value.copy(OFF);
    }
    s.uQuery.value.copy(m.uQuery.value);
    if ((id >= 0) !== (hovered >= 0)) probe.classList.toggle("on", id >= 0);
    hovered = id;

    // Side rail: prompt, direct, engineer, ship sit at thirds of the path.
    const railT = p < 0.25 ? p / 0.75 : p < 0.5 ? 1 / 3 + (p - 0.25) / 0.75 : 2 / 3 + win(0.5, 0.8, p) / 3;
    const railV = railT.toFixed(4);
    const beat = String(p < 0.2 ? 0 : p < 0.45 ? 1 : p < 0.75 ? 2 : 3);
    if (railV !== railLast) rail.style.setProperty("--rail", (railLast = railV));
    if (beat !== rail.dataset.beat) rail.dataset.beat = beat;

    renderer.render(scene, camera);
  };

  const run = () => {
    const should = visible && !document.hidden;
    if (should && !raf) {
      last = performance.now();
      raf = requestAnimationFrame(frame);
    } else if (!should && raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  };
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    run();
  }).observe(root);
  document.addEventListener("visibilitychange", run);

  canvas.addEventListener("webglcontextlost", () => {
    cancelAnimationFrame(raf);
    raf = 0;
    visible = false;
    root.classList.remove("is-live");
  });

  resize();
  frame(performance.now());
  root.classList.add("is-live");
  return true;
}
