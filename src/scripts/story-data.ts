// Shared content for the homepage scroll story. Pure data and 2D drawing, no
// three.js: index.astro renders the static composition from it, and
// story-scene.ts builds the WebGL version from the same source.

// The glyph field in the hero is this prompt, character by character.
export const PROMPT =
  "Design a takeoff canvas for construction estimators. One blueprint page holds 1,366 annotations: counts, lengths and areas. Clicking a marker has to select it inside one frame. Panning has to hold 60 fps on a mid-range laptop. Keep the interface quiet so the drawing stays the loudest thing on screen. Show me four directions before any code. ";

// Four candidate layouts "the AI drafts", as ASCII wireframes.
export const CARD_W = 26; // cells, including the border
export const CARD_H = 15;
export const PICKED = 2; // the canvas-first option wins

const CARDS = [
  {
    label: "A list",
    body: [
      "takeoff items      + new",
      "------------------------",
      "o count  outlets     124",
      "o count  fixtures     86",
      "- length conduit    412'",
      "# area   drywall    3.2k",
      "o count  doors        41",
      "- length baseboard  188'",
      "# area   ceiling    2.9k",
      "o count  sprinklers   77",
      "",
      "1,366 items   page 1/40",
    ],
  },
  {
    label: "B split",
    body: [
      "layers  |  .   .    .   ",
      "[x] elec|    ┌────┐   . ",
      "[x] mech| .  │ o  │  .  ",
      "[ ] arch|    └────┘     ",
      "[ ] plum|  .     .   o  ",
      "--------|   ┌──┐   .    ",
      "counts  | . │o │     .  ",
      " outlets|   └──┘  .     ",
      " lights |  o    .    o  ",
      " doors  |    .     .    ",
      "areas   | .    o     .  ",
      " rooms  |   .     .     ",
    ],
  },
  {
    label: "C canvas",
    body: [
      "[+][-] [o][/][#]    100%",
      " .   o    .    .   o  . ",
      "   ┌───────┐ o   .      ",
      " o │ o   o │   ┌─────┐  ",
      "   │   o   │ . │ o o │ .",
      " . └───────┘   │  o  │  ",
      "    o   .    o └─────┘  ",
      "  .  ┌────┐  .    .   o ",
      " o   │ oo │    o    .   ",
      "   . └────┘ .    .    . ",
      " .    o   .   o    .    ",
      "",
      "1,366 marks     55.7 fps",
    ],
  },
  {
    label: "D stats",
    body: [
      "this sheet         +12%",
      "",
      "   #                    ",
      "   #     #              ",
      " # #  #  #     #        ",
      " # #  #  #  #  #  #     ",
      " # #  #  #  #  #  #  #  ",
      "------------------------",
      "counts  lengths  areas  ",
      "  812     341     213   ",
    ],
  },
];

/** Card i as CARD_H rows of exactly CARD_W characters, border included. */
export function cardRows(i: number): string[] {
  const { label, body } = CARDS[i];
  const inner = CARD_W - 2;
  return [
    `┌─ ${label} `.padEnd(CARD_W - 1, "─") + "┐",
    ...Array.from(
      { length: CARD_H - 2 },
      (_, r) => "│" + (body[r] ?? "").padEnd(inner).slice(0, inner) + "│",
    ),
    "└" + "─".repeat(inner) + "┘",
  ];
}
export const CARD_COUNT = CARDS.length;

// The blueprint sheet, in sheet units.
export const SHEET_W = 1000;
export const SHEET_H = 640;
export const MARKER_COUNT = 1366;
export const TILES_X = 8;
export const TILES_Y = 5;

// [x, y, w, h] rooms of a made-up level 2 floor plan.
const ROOMS = [
  [60, 70, 290, 190],
  [350, 70, 250, 190],
  [600, 70, 340, 120],
  [600, 190, 340, 70],
  [60, 260, 880, 50],
  [60, 310, 220, 210],
  [280, 310, 170, 210],
  [450, 310, 210, 210],
  [660, 310, 280, 210],
];
const ROOM_NAMES = [
  "OPEN OFFICE 201",
  "STUDIO 202",
  "CONFERENCE 203",
  "STORAGE 204",
  "CORRIDOR",
  "LAB 205",
  "WC 206",
  "PANTRY 207",
  "OFFICE 208",
];

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Tile reveal order in 0..1, center out. The sheet shader uses the same formula. */
export function tileOrder(x: number, y: number): number {
  const tx = Math.floor((x / SHEET_W) * TILES_X);
  const ty = Math.floor((y / SHEET_H) * TILES_Y);
  const cx = (tx + 0.5) / TILES_X - 0.5;
  const cy = ((ty + 0.5) / TILES_Y - 0.5) * 0.64;
  return Math.hypot(cx, cy) / 0.56;
}

export type Marker = { x: number; y: number; kind: number };

/** 1,366 annotations spread over the rooms by area: 0 count, 1 length, 2 area. */
export const markers: Marker[] = (() => {
  const rand = rng(1366);
  const total = ROOMS.reduce((s, r) => s + r[2] * r[3], 0);
  const out: Marker[] = [];
  ROOMS.forEach(([x, y, w, h], i) => {
    const n =
      i === ROOMS.length - 1
        ? MARKER_COUNT - out.length
        : Math.round((MARKER_COUNT * w * h) / total);
    const cols = Math.ceil(Math.sqrt((n * w) / h));
    const rows = Math.ceil(n / cols);
    for (let k = 0; k < n; k++) {
      const c = k % cols;
      const r = Math.floor(k / cols);
      const r1 = rand();
      out.push({
        x: x + 10 + ((c + 0.2 + rand() * 0.6) / cols) * (w - 20),
        y: y + 10 + ((r + 0.2 + rand() * 0.6) / rows) * (h - 20),
        kind: i === 4 ? 1 : r1 < 0.72 ? 0 : r1 < 0.86 ? 1 : 2,
      });
    }
  });
  return out;
})();

/** Draws the sheet (without markers) at `scale` canvas px per sheet unit. */
export function drawSheet(ctx: CanvasRenderingContext2D, scale: number): void {
  const line = "rgba(160, 192, 255,";
  ctx.save();
  ctx.scale(scale, scale);
  ctx.fillStyle = "#0f2452";
  ctx.fillRect(0, 0, SHEET_W, SHEET_H);

  ctx.lineWidth = 0.6;
  for (let x = 0; x <= SHEET_W; x += 20) {
    ctx.strokeStyle = `${line} ${x % 100 ? 0.06 : 0.13})`;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, SHEET_H);
    ctx.stroke();
  }
  for (let y = 0; y <= SHEET_H; y += 20) {
    ctx.strokeStyle = `${line} ${y % 100 ? 0.06 : 0.13})`;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(SHEET_W, y);
    ctx.stroke();
  }

  ctx.font = "600 13px ui-monospace, Menlo, Consolas, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  // Column grid bubbles.
  ctx.setLineDash([6, 5]);
  ctx.strokeStyle = `${line} 0.3)`;
  [60, 350, 600, 940].forEach((x, i) => {
    ctx.beginPath();
    ctx.moveTo(x, 44);
    ctx.lineTo(x, 530);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(x, 30, 12, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = `${line} 0.8)`;
    ctx.fillText("ABCD"[i], x, 31);
    ctx.setLineDash([6, 5]);
  });
  ctx.setLineDash([]);

  // Walls.
  ctx.strokeStyle = "rgba(220, 232, 255, 0.85)";
  ctx.lineWidth = 3;
  ROOMS.forEach(([x, y, w, h]) => ctx.strokeRect(x, y, w, h));
  ctx.lineWidth = 6;
  ctx.strokeRect(60, 70, 880, 450);

  // Door swings.
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = `${line} 0.7)`;
  [
    [200, 260, Math.PI, Math.PI * 1.5],
    [470, 260, Math.PI, Math.PI * 1.5],
    [760, 260, Math.PI, Math.PI * 1.5],
    [160, 310, 0, Math.PI * 0.5],
    [330, 310, 0, Math.PI * 0.5],
    [520, 310, 0, Math.PI * 0.5],
    [780, 310, 0, Math.PI * 0.5],
  ].forEach(([x, y, a0, a1]) => {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.arc(x, y, 26, a0, a1);
    ctx.closePath();
    ctx.stroke();
  });

  // Room labels.
  ctx.font = "500 11px ui-monospace, Menlo, Consolas, monospace";
  ctx.fillStyle = `${line} 0.55)`;
  ROOMS.forEach(([x, y, w, h], i) => {
    if (i !== 4) ctx.fillText(ROOM_NAMES[i], x + w / 2, y + h - 14);
  });

  // Overall dimension.
  ctx.strokeStyle = `${line} 0.55)`;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(60, 56);
  ctx.lineTo(940, 56);
  [60, 350, 600, 940].forEach((x) => {
    ctx.moveTo(x - 5, 61);
    ctx.lineTo(x + 5, 51);
  });
  ctx.stroke();

  // Title block.
  ctx.strokeStyle = `${line} 0.5)`;
  ctx.strokeRect(600, 545, 340, 70);
  ctx.beginPath();
  ctx.moveTo(840, 545);
  ctx.lineTo(840, 615);
  ctx.stroke();
  ctx.textAlign = "left";
  ctx.fillStyle = `${line} 0.85)`;
  ctx.font = "600 12px ui-monospace, Menlo, Consolas, monospace";
  ctx.fillText("LEVEL 2  ELECTRICAL", 612, 563);
  ctx.font = "500 10px ui-monospace, Menlo, Consolas, monospace";
  ctx.fillStyle = `${line} 0.6)`;
  ctx.fillText("1,366 ANNOTATIONS", 612, 583);
  ctx.fillText('SCALE 1/8" = 1\'-0"', 612, 600);
  ctx.font = "700 22px ui-monospace, Menlo, Consolas, monospace";
  ctx.fillStyle = `${line} 0.9)`;
  ctx.fillText("E-201", 852, 581);
  ctx.restore();
}

/** Sheet plus markers on a plain 2D canvas: the reduced-motion composition. */
export function paintStaticSheet(canvas: HTMLCanvasElement): void {
  const scale = Math.min(window.devicePixelRatio || 1, 2) * (canvas.clientWidth / SHEET_W);
  if (!scale) return;
  canvas.width = SHEET_W * scale;
  canvas.height = SHEET_H * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  drawSheet(ctx, scale);
  ctx.scale(scale, scale);
  ctx.strokeStyle = "rgba(150, 205, 255, 0.85)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const { x, y, kind } of markers) {
    if (kind === 0) {
      ctx.moveTo(x + 2.6, y);
      ctx.arc(x, y, 2.6, 0, Math.PI * 2);
    } else if (kind === 1) {
      ctx.moveTo(x, y - 3);
      ctx.lineTo(x + 3, y);
      ctx.lineTo(x, y + 3);
      ctx.lineTo(x - 3, y);
      ctx.closePath();
    } else {
      ctx.rect(x - 2.4, y - 2.4, 4.8, 4.8);
    }
  }
  ctx.stroke();
}
