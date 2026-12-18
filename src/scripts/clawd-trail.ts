// The Experience timeline's first dot turns into Clawd, who walks toward the pointer's X and
// down the page as you scroll, leaving footprints. Decoration only: everything is aria-hidden
// and pointer-events: none, and the page never calls this under prefers-reduced-motion.
import { clawdSVG } from "./clawd";
import "../styles/clawd-trail.css";

const ANCHOR = 0.6; // Clawd's Y follows this line of the viewport, a bit low so more trail shows above
const WALK = 240; // px/s, top walking speed on X
const STEP = 10; // px travelled per leg frame
const PRINT_EVERY = 34; // px travelled per pair of footprints
const MAX_PRINTS = 160;
const FADE = 60; // the oldest this many prints fade out

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

export function startTrail(line: HTMLElement) {
  const dot = line.querySelector<HTMLElement>(".rounded-full"); // the first entry's dot
  if (!dot) return;

  const layer = document.createElement("div");
  layer.className = "clawd-trail";
  layer.setAttribute("aria-hidden", "true");
  layer.innerHTML =
    '<div class="clawd"><div class="clawd-body"><span class="clawd-dot"></span><span class="clawd-sprite"></span></div></div>';
  line.prepend(layer); // first, so the entries paint over the prints
  const clawd = layer.firstElementChild as HTMLElement;
  const body = clawd.firstElementChild as HTMLElement;
  const sprite = body.lastElementChild as HTMLElement;
  const frames = [clawdSVG(0, "currentColor"), clawdSVG(1, "currentColor")];
  sprite.innerHTML = frames[0];
  dot.style.visibility = "hidden"; // our own dot stands in for it, in the same spot

  let pointerX: number | null = null;
  addEventListener("pointermove", (e) => {
    if (e.pointerType !== "touch") pointerX = e.clientX;
  });
  // Touch has no hover: walk to the last tap. detail 0 is a keyboard click, which has no X.
  addEventListener("click", (e) => {
    if (e.detail) pointerX = e.clientX;
  });

  let x = NaN, y = NaN, travelled = 0, sincePrint = 0, frame = 0, side = 1;
  let px = 0, py = 0; // last footprint
  let raf = 0, last = 0;
  const prints: HTMLElement[] = [];

  const drop = () => {
    const p = document.createElement("span");
    p.className = "clawd-print";
    const angle = Math.atan2(y - py, x - px) - Math.PI / 2;
    const feet = sprite.offsetHeight / 2 - 3;
    p.style.transform = `translate(${Math.round(x)}px, ${Math.round(y + feet)}px) rotate(${angle}rad) scaleX(${(side = -side)})`;
    layer.append(p);
    prints.push(p);
    if (prints.length > MAX_PRINTS) prints.shift()!.remove();
    prints.forEach((q, i) => {
      const age = prints.length - 1 - i;
      q.style.opacity = String(clamp((MAX_PRINTS - age) / FADE, 0, 1));
    });
    px = x;
    py = y;
  };

  const tick = (now: number) => {
    raf = requestAnimationFrame(tick);
    const dt = clamp((now - last) / 1000, 0.001, 0.05);
    last = now;

    const box = line.getBoundingClientRect();
    const d = dot.getBoundingClientRect();
    const homeX = d.left + d.width / 2 - box.left;
    const homeY = d.top + d.height / 2 - box.top;
    if (Number.isNaN(x)) [x, y, px, py] = [homeX, homeY, homeX, homeY];

    // Above the start Clawd heads home to the dot; past it, Y follows scroll and X the pointer.
    const scrolled = innerHeight * ANCHOR - box.top;
    const out = scrolled <= homeY;
    const ty = clamp(scrolled, homeY, box.height);
    const tx =
      out || pointerX === null
        ? homeX
        : clamp(pointerX - box.left, homeX, box.width - sprite.offsetWidth / 2);

    const dx = tx - x;
    const mx = Math.abs(dx) < 0.5 ? dx : Math.sign(dx) * Math.min(WALK, Math.abs(dx) * 4) * dt;
    const my = Math.abs(ty - y) < 0.5 ? ty - y : (ty - y) * Math.min(1, dt * 10);
    x += mx;
    y += my;
    const moved = Math.hypot(mx, my);

    const home = out && Math.abs(x - homeX) < 1 && Math.abs(y - homeY) < 1;
    clawd.classList.toggle("is-walking", !home);

    travelled += moved;
    const f = moved > 0.3 ? Math.floor(travelled / STEP) % 2 : 0;
    if (f !== frame) sprite.innerHTML = frames[(frame = f)];

    sincePrint += moved;
    if (!home && sincePrint >= PRINT_EVERY) {
      sincePrint = 0;
      drop();
    }

    clawd.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    // The sprite is symmetric, so a flip would not show; leaning into the walk shows the heading.
    body.style.rotate = `${clamp((mx / dt) * 0.045, -8, 8)}deg`;
  };

  // The loop runs only while the timeline is on screen.
  new IntersectionObserver(([e]) => {
    cancelAnimationFrame(raf);
    if (e.isIntersecting) raf = requestAnimationFrame(tick);
  }).observe(line);
}
