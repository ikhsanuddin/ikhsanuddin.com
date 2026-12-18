// Homepage story: the side rail, the Work funnel and the Review crew, all
// driven from scroll in one rAF loop. The sky and its stars live in sky.ts.
import { startSky, type Funnel } from "./sky";
import type { Pose } from "./review-crew";

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => x * x * (3 - 2 * x);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const backOut = (t: number) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export function initStory(root: HTMLElement) {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const wide = matchMedia("(min-width: 760px)");
  const header = document.querySelector("header");
  const sections = [...root.querySelectorAll<HTMLElement>("section")];
  const [about, work, review] = sections;
  const rail = root.querySelector<HTMLElement>(".rail")!;
  const links = [...rail.querySelectorAll("a")];
  const sky = root.querySelector<HTMLCanvasElement>(".sky")!;

  let setFunnel: ((f: Funnel) => void) | null = null;
  try {
    setFunnel = startSky(sky, about.querySelector(".about-body")!, still);
    if (setFunnel) root.classList.add("sky-on");
  } catch {
    // no sky: the gradient stays
  }
  // The portrait's mask image loads once Work is a screen away.
  new IntersectionObserver(
    ([e], io) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      work.classList.add("face-on");
    },
    { rootMargin: "100% 0px" },
  ).observe(work);

  // Rail: the dot sits on stop i when section i reaches the scroll padding.
  const pad = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
  let current = 0;
  const updateRail = () => {
    const tops = sections.map((s) => s.getBoundingClientRect().top - pad);
    let i = 0;
    while (i < 3 && tops[i + 1] <= 1) i++;
    const f = i < 3 ? clamp(-tops[i] / (tops[i + 1] - tops[i])) : 0;
    rail.style.setProperty("--rail", ((i + f) / 3).toFixed(4));
    if (i !== current) {
      links[current].removeAttribute("aria-current");
      links[i].setAttribute("aria-current", "true");
      current = i;
    }
    // Night is About, plus Work until the funnel floods it with the page colour.
    const a = about.getBoundingClientRect().bottom;
    const w = work.getBoundingClientRect().bottom;
    const night = (y: number) => a > y || (!still && !!setFunnel && flood < 0.5 && w > y);
    rail.classList.toggle("on-sky", night(innerHeight / 2));
    header?.classList.toggle("dark", night(header?.offsetHeight ?? 64));
  };
  let flood = 1;

  // Review crew: 3D Clawds in one canvas, loaded once Review is a screen away.
  const stage = review.querySelector<HTMLElement>(".review-stage")!;
  const slot = review.querySelector<HTMLElement>(".report-slot")!;
  const canvas = review.querySelector<HTMLCanvasElement>(".crew")!;
  const n = still ? 1 : 5 + Math.floor(Math.random() * 6);
  let draw: ((poses: Pose[], px: number) => void) | null = null;
  const spots = () => {
    const st = stage.getBoundingClientRect();
    const sl = slot.getBoundingClientRect();
    const px = wide.matches ? 54 : 40; // stage px per model unit (Clawd's height)
    // Clawd stands at the report's bottom-left corner, clear of the note text on a desktop.
    const M = wide.matches
      ? [sl.left - st.left - 0.15 * px, sl.bottom - st.top + 0.55 * px]
      : [sl.left - st.left + 0.3 * px, sl.bottom - st.top + 0.2 * px];
    return { st, px, M };
  };
  const paintStill = () => {
    const { px, M } = spots();
    draw?.([{ x: M[0], y: M[1], s: 1, yaw: 0.3, roll: 0, hop: 0, prop: 0, ticked: false, hi: true }], px);
  };
  new IntersectionObserver(
    ([e], io) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      import("./review-crew")
        .then(({ loadCrew }) => loadCrew(canvas, n))
        .then((d) => {
          draw = d;
          if (still) paintStill();
          else kick();
        })
        .catch(() => {}); // no WebGL: the report still stands on its own
    },
    { rootMargin: "100% 0px" },
  ).observe(review);

  if (still) {
    addEventListener("scroll", updateRail, { passive: true });
    addEventListener("resize", paintStill);
    updateRail();
    return;
  }

  // Work: from the moment it enters, a V of light rises and sucks the stars in
  // (About scrolls away meanwhile), floods the screen, and the stars fly back
  // out to draw the portrait and the four cards. The real ones fade in under
  // them and the cards fan out. All of it is a function of scroll.
  const targets = [...work.querySelectorAll<HTMLElement>(".term"), work.querySelector<HTMLElement>(".face")!];
  const updateWork = () => {
    const r = work.getBoundingClientRect();
    const p = clamp((innerHeight - r.top) / r.height);
    const k = (from: number, span: number) => clamp((p - from) / span);
    flood = smooth(k(0.3, 0.12));
    const cards = smooth(k(0.6, 0.06));
    const vars = { show: smooth(k(0.44, 0.1)), cards, ink: smooth(k(0.63, 0.07)), fan: smooth(k(0.68, 0.14)) };
    for (const [name, v] of Object.entries(vars)) work.style.setProperty(`--${name}`, v.toFixed(3));
    if (!setFunnel) return;
    const c = sky.getBoundingClientRect();
    setFunnel({
      rise: smooth(k(0, 0.22)),
      suck: k(0.04, 0.3),
      flood,
      build: k(0.4, 0.22),
      cards,
      rects: targets.flatMap((t) => {
        const b = t.getBoundingClientRect();
        return [b.left - c.left, b.top - c.top, b.width, b.height];
      }),
    });
  };
  // A keyboard user tabbing into Work lands on the finished scene.
  work.addEventListener("focusin", (e) => {
    if (!(e.target as HTMLElement).matches(":focus-visible")) return;
    const r = work.getBoundingClientRect();
    if ((innerHeight - r.top) / r.height < 0.84)
      scrollTo({ top: scrollY + r.top - innerHeight + 0.84 * r.height, behavior: "instant" });
  });

  // Review: one Clawd drops in, splits into the clones, they scurry around with props,
  // merge back, the report opens and gets stamped, Clawd waves and runs off. Positions are
  // a function of scroll (plus a wander while busy), so scrolling up plays it backward.
  const paths = Array.from({ length: n }, () =>
    Array.from({ length: 4 }, () => [0.06 + Math.random() * 0.88, 0.2 + Math.random() * 0.75]),
  );
  const seed = paths.map(() => Math.random() * 6.3);
  const gaitState = paths.map(() => ({ x: NaN, y: 0, yaw: 0, step: 0, gait: 0, idle: 0 }));
  let last = 0;

  const updateReview = (now: number) => {
    const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
    last = now;
    const r = review.getBoundingClientRect();
    const v = clamp(-r.top / (r.height - innerHeight));
    const { st, px, M } = spots();
    const W = st.width;
    const H = st.height;
    const S = [W / 2, H * 0.62];
    review.style.setProperty("--rt", smooth(clamp((v - 0.6) / 0.14)).toFixed(3));
    review.style.setProperty("--st", (clamp((v - 0.73) / 0.05) ** 2).toFixed(3));

    const poses = gaitState.map((g, i): Pose => {
      const path = paths[i].map(([fx, fy]) => [fx * W, fy * H]);
      let [x, y] = M;
      let s = i ? 0 : 1;
      let moves = true;
      let prop = 0;
      let ticked = false;
      let hi = false;
      let wave = 0;
      if (v < 0.08) {
        x = S[0];
        y = lerp(-0.4 * px, S[1], backOut(v / 0.08));
        moves = false;
      } else if (v < 0.18) {
        const b = smooth((v - 0.08) / 0.1);
        x = lerp(S[0], path[0][0], b);
        y = lerp(S[1], path[0][1], b);
        if (i) s = b;
      } else if (v < 0.5) {
        const k = (v - 0.18) / 0.32;
        const seg = Math.min(k * 3, 2.999);
        const j = Math.floor(seg);
        const f = smooth(seg - j);
        const wander = Math.sin(Math.PI * k) * Math.min(W, H) * 0.05;
        x = lerp(path[j][0], path[j + 1][0], f) + Math.sin(now / 760 + seed[i]) * wander;
        y = lerp(path[j][1], path[j + 1][1], f) + Math.sin(now / 470 + seed[i] * 2) * wander * 0.6;
        s = 1;
        prop = clamp(Math.sin(Math.PI * k) * 5);
        ticked = k > 0.35 + (i % 4) * 0.1;
      } else if (v < 0.6) {
        const d = smooth((v - 0.5) / 0.1);
        x = lerp(path[3][0], M[0], d);
        y = lerp(path[3][1], M[1], d);
        if (i) s = 1 - clamp((d - 0.7) / 0.3);
      } else if (v < 0.79) {
        moves = false;
      } else if (v < 0.88) {
        // Stamped: Clawd switches to the hi pose and waves once.
        moves = false;
        hi = true;
        wave = Math.sin(((v - 0.79) / 0.09) * Math.PI * 2) * 0.16;
      } else {
        const k = (v - 0.88) / 0.12;
        x = M[0] + 1.5 * px * k;
        y = lerp(M[1], H + 1.6 * px, k * k);
      }

      // Face the way it walks (down the page is toward the reader), waddle while walking,
      // and turn back to the reader once it stands still.
      if (Number.isNaN(g.x)) [g.x, g.y] = [x, y];
      const dx = x - g.x;
      const dy = y - g.y;
      [g.x, g.y] = [x, y];
      const moved = Math.hypot(dx, dy);
      const walking = moves && moved / dt > 12;
      g.idle = walking ? 0 : g.idle + dt;
      const want = walking ? Math.atan2(dx, dy) : g.idle > 0.25 || hi ? 0 : g.yaw;
      g.yaw = wrap(g.yaw + wrap(want - g.yaw) * Math.min(1, dt * 10));
      g.step += (moved / px) * 9;
      g.gait += ((walking ? 1 : 0) - g.gait) * Math.min(1, dt * 8);
      if (g.gait < 0.01) g.gait = 0;
      return {
        x,
        y,
        s,
        yaw: g.yaw,
        roll: Math.sin(g.step) * 0.14 * g.gait + wave,
        hop: Math.abs(Math.sin(g.step)) * 0.07 * g.gait,
        prop,
        ticked,
        hi,
      };
    });
    if (reviewOn) draw?.(poses, px);
  };

  let raf = 0;
  let reviewOn = false;
  const frame = (now: number) => {
    raf = 0;
    updateWork();
    updateRail();
    updateReview(now);
    if (reviewOn) kick(); // the crew keeps scurrying while it is on screen
  };
  const kick = () => {
    if (!raf) raf = requestAnimationFrame(frame);
  };
  addEventListener("scroll", kick, { passive: true });
  addEventListener("resize", kick);

  root.classList.add("is-live");
  new IntersectionObserver(([e]) => {
    reviewOn = e.isIntersecting;
    kick();
  }).observe(review);
  kick();
}
