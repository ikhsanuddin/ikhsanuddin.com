// The Experience timeline's first dot turns into Clawd (Ikhsan's 3D print model, see
// scripts/clawd-glb.py), who walks toward the pointer's X and down the page as you scroll,
// leaving footprints. Decoration only: everything is aria-hidden and pointer-events: none,
// and the page never calls this under prefers-reduced-motion.
import "../styles/clawd-trail.css";

const ANCHOR = 0.6; // Clawd's Y follows this line of the viewport, a bit low so more trail shows above
const WALK = 240; // px/s, top walking speed on X
const PRINT_EVERY = 34; // px travelled per pair of footprints
const MAX_PRINTS = 160;
const FADE = 60; // the oldest this many prints fade out
const TILT = Math.PI / 6; // the page is the ground, seen from the front and 30 degrees above
const LOOK_Y = 0.5; // model units (1 = Clawd's height): the canvas center sits this high above the feet
const HALF = 1.05; // half the camera frustum, room for Clawd turned 45 degrees
const HI_NEAR = 140; // px: a resting Clawd waves when the pointer (or a tap) is this close
const WAVE = 1.2; // s of wiggle before the wave holds still

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

type Draw = (yaw: number, roll: number, hop: number, waving: boolean) => void;

async function loadClawd(canvas: HTMLCanvasElement): Promise<Draw> {
  // three is already a lazy chunk for the hero; this shares it. Destructured awaits (not a
  // namespace or Promise.all) so Rollup can still tree-shake three.
  const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
  const { MeshoptDecoder } = await import("three/addons/libs/meshopt_decoder.module.js");
  const { DirectionalLight, Group, HemisphereLight, OrthographicCamera, Scene, WebGLRenderer } =
    await import("three");
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const [walk, hi] = await Promise.all(
    ["/models/clawd.glb", "/models/clawd-hi.glb"].map((url) => loader.loadAsync(url)),
  );

  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const scene = new Scene();
  scene.add(new HemisphereLight(0xffffff, 0x8a6a5a, 1.6));
  const sun = new DirectionalLight(0xffffff, 1.6);
  sun.position.set(1.5, 3, 2.5);
  scene.add(sun);
  const turn = new Group(); // yaw toward where Clawd walks
  const sway = new Group(); // waddle and hop, around Clawd's own forward axis
  sway.add(walk.scene, hi.scene);
  turn.add(sway);
  scene.add(turn);
  const camera = new OrthographicCamera(-HALF, HALF, HALF, -HALF, 0.1, 20);
  camera.position.set(0, LOOK_Y + 5 * Math.sin(TILT), 5 * Math.cos(TILT));
  camera.lookAt(0, LOOK_Y, 0);

  let size = 0;
  return (yaw, roll, hop, waving) => {
    if (canvas.clientWidth !== size) renderer.setSize((size = canvas.clientWidth), size, false);
    turn.rotation.y = yaw;
    sway.rotation.z = roll;
    sway.position.y = hop;
    walk.scene.visible = !waving;
    hi.scene.visible = waving;
    renderer.render(scene, camera);
  };
}

export function startTrail(line: HTMLElement) {
  const dot = line.querySelector<HTMLElement>(".rounded-full"); // the first entry's dot
  if (!dot) return;

  const layer = document.createElement("div");
  layer.className = "clawd-trail";
  layer.setAttribute("aria-hidden", "true");
  layer.innerHTML =
    '<div class="clawd"><div class="clawd-body"><span class="clawd-dot"></span><canvas class="clawd-canvas"></canvas></div></div>';
  line.prepend(layer); // first, so the entries paint over the prints
  const clawd = layer.firstElementChild as HTMLElement;
  const canvas = clawd.querySelector("canvas")!;
  dot.style.visibility = "hidden"; // our own dot stands in for it, in the same spot

  // Until the model loads (or if WebGL is missing) the dot itself rolls along the same path.
  let draw: Draw | null = null;
  loadClawd(canvas).then((d) => (draw = d), () => {});

  let pointer: { x: number; y: number } | null = null;
  addEventListener("pointermove", (e) => {
    if (e.pointerType !== "touch") pointer = { x: e.clientX, y: e.clientY };
  });
  // Touch has no hover: walk to the last tap. detail 0 is a keyboard click, which has no position.
  addEventListener("click", (e) => {
    if (e.detail) pointer = { x: e.clientX, y: e.clientY };
  });

  let x = NaN, y = NaN, sincePrint = 0, side = 1;
  let yaw = 0, phase = 0, gait = 0, idle = 0, waved = 0;
  let px = 0, py = 0; // last footprint
  let raf = 0, last = 0, drawn = "";
  const prints: HTMLElement[] = [];
  // Canvas px per model unit times how far below the canvas center the feet sit.
  const feet = () => (LOOK_Y * Math.cos(TILT) * canvas.clientWidth) / (2 * HALF);

  const drop = () => {
    const p = document.createElement("span");
    p.className = "clawd-print";
    const angle = Math.atan2(y - py, x - px) - Math.PI / 2;
    p.style.transform = `translate(${Math.round(x)}px, ${Math.round(y + feet())}px) rotate(${angle}rad) scaleX(${(side = -side)})`;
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
      out || !pointer
        ? homeX
        : clamp(pointer.x - box.left, homeX, box.width - canvas.clientWidth / 3);

    const dx = tx - x;
    const mx = Math.abs(dx) < 0.5 ? dx : Math.sign(dx) * Math.min(WALK, Math.abs(dx) * 4) * dt;
    const my = Math.abs(ty - y) < 0.5 ? ty - y : (ty - y) * Math.min(1, dt * 10);
    x += mx;
    y += my;
    const moved = Math.hypot(mx, my);

    const home = out && Math.abs(x - homeX) < 1 && Math.abs(y - homeY) < 1;
    clawd.classList.toggle("is-walking", !!draw && !home);

    sincePrint += moved;
    if (!home && sincePrint >= PRINT_EVERY) {
      sincePrint = 0;
      drop();
    }

    clawd.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    if (!draw || home) return;

    // Face the way Clawd walks (down the page is toward the camera); face the reader when resting.
    const walking = moved / dt > 20;
    idle = walking ? 0 : idle + dt;
    const near =
      !!pointer && Math.hypot(pointer.x - box.left - x, pointer.y - box.top - y) < HI_NEAR;
    const waving = idle > 0.4 && near;
    waved = waving ? waved + dt : 0;
    const want = walking ? Math.atan2(mx, my) : idle > 0.3 ? 0 : yaw;
    yaw = wrap(yaw + wrap(want - yaw) * Math.min(1, dt * 10));

    // A blocky waddle: roll side to side and hop once per step.
    phase += moved * 0.25;
    gait += ((walking ? 1 : 0) - gait) * Math.min(1, dt * 8);
    if (gait < 0.01) gait = 0;
    let roll = Math.sin(phase) * 0.14 * gait;
    const hop = Math.abs(Math.sin(phase)) * 0.06 * gait;
    if (waving && waved < WAVE) roll += Math.sin(waved * 14) * 0.08 * (1 - waved / WAVE);

    // Render only when the pose changed.
    const key = [yaw, roll, hop].map((v) => v.toFixed(3)).join() + waving + canvas.clientWidth;
    if (key !== drawn) draw(yaw, roll, hop, waving);
    drawn = key;
  };

  // The loop runs only while the timeline is on screen.
  new IntersectionObserver(([e]) => {
    cancelAnimationFrame(raf);
    if (e.isIntersecting) raf = requestAnimationFrame(tick);
  }).observe(line);
}
