// Homepage story: the side rail, the Work rain and the Review crew, all
// driven from scroll in one rAF loop. The sky and its stars live in sky.ts.
import { startSky, type Rain } from "./sky";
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
  const skyWrap = sky.parentElement!;

  let setRain: ((f: Rain) => void) | null = null;
  try {
    setRain = startSky(sky, about.querySelector(".about-body")!, still);
    if (setRain) root.classList.add("sky-on");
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

  // Rail stops: the scroll offset where each scene is finished (Work settled with the fan
  // open, Review with the report open before the stamp), not where its section starts.
  const pad = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
  const stopY = () =>
    sections.map((s, i) => {
      const r = s.getBoundingClientRect();
      const top = r.top + scrollY;
      if (i === 0) return 0;
      if (i === 3) return Math.max(top - pad, top + r.height - innerHeight);
      if (still) return top;
      return i === 1 ? top + 0.95 * r.height - innerHeight : top + 0.725 * (r.height - innerHeight);
    });
  // The dot sits on stop i at its offset; the label is current once its section is in.
  let current = 0;
  const updateRail = () => {
    const Y = stopY();
    let d = 0;
    while (d < 3 && scrollY >= Y[d + 1]) d++;
    const f = d < 3 ? clamp((scrollY - Y[d]) / (Y[d + 1] - Y[d])) : 0;
    rail.style.setProperty("--rail", ((d + f) / 3).toFixed(4));
    let i = 0;
    while (i < 3 && sections[i + 1].getBoundingClientRect().top - pad <= 1) i++;
    if (i !== current) {
      links[current].removeAttribute("aria-current");
      links[i].setAttribute("aria-current", "true");
      current = i;
    }
    // Night is About, plus Work until the page colour has washed down past y.
    const a = about.getBoundingClientRect().bottom;
    const w = work.getBoundingClientRect().bottom;
    const washed = (y: number) => y < (1.3 * flood - 0.15) * innerHeight; // the band's middle
    const night = (y: number) => a > y || (!still && !!setRain && !washed(y) && w > y);
    rail.classList.toggle("on-sky", night(innerHeight / 2));
    header?.classList.toggle("dark", night(header?.offsetHeight ?? 64));
  };
  let flood = 1;
  let workP = 0;

  // A rail click goes to the finished scene, with the hash and focus a plain anchor would give.
  const go = (i: number, behavior: ScrollBehavior) => scrollTo({ top: stopY()[i], behavior });
  links.forEach((a, i) =>
    a.addEventListener("click", (e) => {
      if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      go(i, still ? "instant" : "smooth");
      if (location.hash !== a.hash) history.pushState(null, "", a.hash);
      sections[i].focus({ preventScroll: true });
    }),
  );
  const linked = links.findIndex((a) => a.hash === location.hash);
  if (linked > 0) addEventListener("load", () => go(linked, "instant"), { once: true });

  // The crew: 3D Clawds in one canvas fixed over the viewport. Clawd first stands big
  // beside the Work portrait, then walks into Review. Loaded once either is close.
  const stage = review.querySelector<HTMLElement>(".review-stage")!;
  const slot = review.querySelector<HTMLElement>(".report-slot")!;
  const canvas = review.querySelector<HTMLCanvasElement>(".crew")!;
  const workStage = work.querySelector<HTMLElement>(".work-stage")!;
  const stand = work.querySelector<HTMLElement>(".stand")!;
  const n = still ? 2 : 5 + Math.floor(Math.random() * 6);
  let draw: ((poses: Pose[], px: number) => void) | null = null;
  const spots = () => {
    const st = stage.getBoundingClientRect();
    const sl = slot.getBoundingClientRect();
    const a = stand.getBoundingClientRect();
    const px = wide.matches ? 54 : 40; // px per model unit (Clawd's height) in Review
    const big = a.width / 3 / px; // and how much bigger he stands in Work: the CSS sizes his glow
    // Clawd stands at the report's bottom-left corner, clear of the note text on a desktop.
    const M = wide.matches
      ? [sl.left - st.left - 0.15 * px, sl.bottom - st.top + 0.55 * px]
      : [sl.left - st.left + 0.3 * px, sl.bottom - st.top + 0.2 * px];
    // On his glow, as an offset inside Work's stage: while Work is pinned that is the
    // viewport, and Clawd keeps that spot on screen while Review scrolls in.
    const b = workStage.getBoundingClientRect();
    // (The 30 degree tilt puts his front half a unit below the feet point.)
    const T = [a.left + a.width / 2 - b.left, a.bottom - a.height * 0.35 - b.top - 0.5 * big * px];
    return { st, px, big, M, T, b };
  };
  const rest = { yaw: 0, roll: 0, hop: 0, prop: 0, ticked: false, hi: false };
  const paintStill = () => {
    const { st, px, big, M, T, b } = spots();
    const seen = (y: number, h: number) => (y > -h && y < innerHeight + h ? 1 : 0);
    draw?.(
      [
        { ...rest, x: st.left + M[0], y: st.top + M[1], s: seen(st.top + M[1], px), yaw: 0.3, hi: true },
        { ...rest, x: b.left + T[0], y: b.top + T[1], s: big * seen(b.top + T[1], big * px), hi: true },
      ],
      px,
    );
  };
  let loading = false;
  const load = () => {
    if (loading) return;
    loading = true;
    import("./review-crew")
      .then(({ loadCrew }) => loadCrew(canvas, n))
      .then((d) => {
        draw = d;
        if (still) paintStill();
        else kick();
      })
      .catch(() => {}); // no WebGL: the report still stands on its own
  };
  const near = (el: Element, margin: string) =>
    new IntersectionObserver(([e]) => e.isIntersecting && load(), { rootMargin: margin }).observe(el);
  near(review, "100% 0px");

  if (still) {
    near(stand, "50% 0px");
    let queued = 0;
    const paint = () => {
      queued = 0;
      updateRail();
      paintStill();
    };
    const queue = () => (queued ||= requestAnimationFrame(paint));
    addEventListener("scroll", queue, { passive: true });
    addEventListener("resize", queue);
    paint();
    return;
  }

  // Work: as About scrolls away the sky stops turning and its stars fall like
  // rain onto the portrait and the four cards, while the night fades to the page
  // colour. The real ones fade in under them and the cards fan out. All of it is
  // a function of scroll.
  const face = work.querySelector<HTMLElement>(".face")!;
  const targets = [...work.querySelectorAll<HTMLElement>(".term"), face];
  // The face's CSS expression loop restarts from the grin when it comes back on screen or to the tab.
  document.addEventListener("visibilitychange", () => face.classList.remove("live"));
  let art: HTMLImageElement[] = []; // held, or the browser may drop them before a switch
  const updateWork = () => {
    const r = work.getBoundingClientRect();
    const p = clamp((innerHeight - r.top) / r.height);
    workP = p;
    if (p > 0.45) load();
    const k = (from: number, span: number) => clamp((p - from) / span);
    flood = smooth(k(0.24, 0.2));
    skyWrap.style.setProperty("--wash", flood.toFixed(3));
    const cards = smooth(k(0.6, 0.06));
    const vars = {
      show: smooth(k(0.44, 0.1)),
      cards,
      ink: smooth(k(0.63, 0.07)),
      fan: smooth(k(0.68, 0.14)),
      clawd: smooth(k(0.7, 0.12)),
    };
    for (const [name, v] of Object.entries(vars)) work.style.setProperty(`--${name}`, v.toFixed(3));
    const f = face.getBoundingClientRect();
    const live = vars.ink === 1 && f.bottom > 0 && f.top < innerHeight && !document.hidden;
    face.classList.toggle("live", live);
    // The first time it plays, fetch the other theme's art too, so a theme switch mid-loop never shows
    // an empty panel. CORS like mask-image, or the browser will not reuse it.
    if (live && !art.length)
      art = face.dataset.art!.split(" ").map((src) => Object.assign(new Image(), { crossOrigin: "anonymous", src }));
    if (!setRain) return;
    // Where they land once Work is pinned at the top, so the rain aims true while it scrolls in.
    const c = sky.getBoundingClientRect();
    const s = workStage.getBoundingClientRect();
    setRain({
      fall: k(0.12, 0.42),
      wash: flood,
      cards,
      rects: targets.flatMap((t) => {
        const b = t.getBoundingClientRect();
        return [b.left - c.left, b.top - s.top, b.width, b.height];
      }),
    });
  };
  // A keyboard user tabbing into Work lands on the finished scene.
  work.addEventListener("focusin", (e) => {
    if (e.target === work || !(e.target as HTMLElement).matches(":focus-visible")) return;
    const r = work.getBoundingClientRect();
    if ((innerHeight - r.top) / r.height < 0.84) go(1, "instant");
  });

  // Clawd pops up big beside the portrait as the fan opens and waves. Review pins with him still
  // on screen; he walks in, shrinking to size, splits into the clones, they scurry around
  // with props, merge back, the report opens and gets stamped, Clawd waves and runs off.
  // Positions are a function of scroll (plus a wander while busy), so it plays backward too.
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
    const { st, px, big, M, T } = spots();
    const W = st.width;
    const H = st.height;
    const S = [W / 2, H * 0.62];
    review.style.setProperty("--rt", smooth(clamp((v - 0.6) / 0.12)).toFixed(3)); // open by 0.72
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
      let screen = false; // already in viewport px, not Review stage px
      if (r.top > 0) {
        const k = clamp((workP - 0.7) / 0.12);
        x = T[0];
        y = lerp(innerHeight + 1.4 * big * px, T[1], backOut(k));
        s = i || !k ? 0 : big;
        moves = false;
        screen = true;
        hi = workP > 0.84;
        if (hi) wave = Math.sin(clamp((workP - 0.84) / 0.1) * Math.PI * 2) * 0.16;
      } else if (v < 0.08) {
        const b = smooth(v / 0.08);
        x = lerp(T[0], S[0], b);
        y = lerp(T[1], S[1], b);
        if (!i) s = lerp(big, 1, b);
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
        if (v >= 1) s = 0; // gone, or the fixed canvas would bring him back as the stage scrolls up
      }

      if (!screen) [x, y] = [x + st.left, y + st.top];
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
      g.step += (moved / (px * Math.max(s, 1))) * 9;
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
    draw?.(poses, px);
  };

  let raf = 0;
  let reviewOn = false;
  const frame = (now: number) => {
    raf = 0;
    updateWork();
    updateRail();
    updateReview(now);
    if (reviewOn || workP > 0.66) kick(); // the crew keeps moving while it is on screen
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
