// Homepage story: the side rail, the Work agents and the Review crew, all
// driven from scroll in one rAF loop. The sky lives in sky.ts.
import { startSky } from "./sky";

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => x * x * (3 - 2 * x);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const backOut = (t: number) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2;

// Props in Clawd's pixel style: laptop, checkbox (ticked midway), box.
const PROPS = [
  `<svg viewBox="0 0 8 6" shape-rendering="crispEdges"><rect x="1" width="6" height="4" fill="#521c0d"/><rect x="2" y="1" width="3" height="1" fill="#ff9b45"/><rect x="2" y="2" width="4" height="1" fill="#f4e7e1"/><rect y="4" width="8" height="1" fill="#b93a12"/></svg>`,
  `<svg viewBox="0 0 7 7"><rect width="7" height="7" fill="#521c0d"/><rect x="1" y="1" width="5" height="5" fill="#fff7ec"/><path d="M1.6 3.6 3 5 5.6 1.6" fill="none" stroke="#b93a12" stroke-width="1.3"/></svg>`,
  `<svg viewBox="0 0 9 7" shape-rendering="crispEdges"><rect width="9" height="7" fill="#521c0d"/><rect x="1" y="1" width="7" height="5" fill="#ff9b45"/><rect x="1" y="3" width="7" height="1" fill="#b93a12"/></svg>`,
];

export function initStory(root: HTMLElement) {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const wide = matchMedia("(min-width: 760px)");
  const header = document.querySelector("header");
  const [about, work, review] = root.querySelectorAll<HTMLElement>(":scope > section");
  const sections = [...root.querySelectorAll<HTMLElement>(":scope > section")];
  const rail = root.querySelector<HTMLElement>(".rail")!;
  const links = [...rail.querySelectorAll("a")];
  const skyBox = about.querySelector<HTMLElement>(".sky-box")!;

  try {
    if (startSky(skyBox.querySelector("canvas")!, about.querySelector(".about-body")!, still))
      root.classList.add("sky-on");
  } catch {
    // no sky: the gradient stays
  }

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
    const skyBottom = skyBox.getBoundingClientRect().bottom;
    rail.classList.toggle("on-sky", skyBottom > innerHeight / 2);
    header?.classList.toggle("dark", skyBottom > (header?.offsetHeight ?? 64));
  };

  if (still) {
    addEventListener("scroll", updateRail, { passive: true });
    updateRail();
    return;
  }

  // Work: the monitors light up, then each agent window flies out of one.
  const screens = [...work.querySelectorAll<HTMLElement>(".screen")];
  const agents = [...work.querySelectorAll<HTMLElement>(".agent")];
  const updateWork = () => {
    const vh = innerHeight;
    const r = work.getBoundingClientRect();
    const p = clamp(-r.top / (r.height - vh));
    const pinned = wide.matches;
    const on = pinned ? p / 0.1 : (vh * 0.85 - screens[0].getBoundingClientRect().top) / (vh * 0.3);
    work.style.setProperty("--on", clamp(on).toFixed(3));
    agents.forEach((a, i) => {
      const slot = a.getBoundingClientRect(); // the window inside moves, the slot does not
      const s = screens[Number(a.dataset.from)].getBoundingClientRect();
      const t = pinned ? (p - 0.1 - i * 0.12) / 0.22 : (vh - slot.top) / (vh * 0.35) - (i % 2) * 0.3;
      const l = pinned ? (p - 0.24 - i * 0.12) / 0.26 : (vh * 0.8 - slot.top) / (vh * 0.3) - (i % 2) * 0.3;
      a.style.setProperty("--dx", `${s.left + s.width / 2 - slot.left - slot.width / 2}px`);
      a.style.setProperty("--dy", `${s.top + s.height / 2 - slot.top - slot.height / 2}px`);
      a.style.setProperty("--t", smooth(clamp(t)).toFixed(3));
      a.style.setProperty("--l", clamp(l).toFixed(3));
    });
  };

  // Review: one Clawd drops in, splits into 5 to 10 clones that scurry around
  // with props, merges back, opens the report, stamps it and runs off.
  const stage = review.querySelector<HTMLElement>(".review-stage")!;
  const slot = review.querySelector<HTMLElement>(".report-slot")!;
  const main = slot.querySelector<HTMLElement>(".clawd")!;
  const n = 5 + Math.floor(Math.random() * 6);
  const crew = [main, ...Array.from({ length: n - 1 }, () => main.cloneNode(true) as HTMLElement)];
  const paths = crew.map(() =>
    Array.from({ length: 4 }, () => [0.03 + Math.random() * 0.94, 0.12 + Math.random() * 0.8]),
  );
  const phase = crew.map(() => Math.random() * 6.3);
  const facing = crew.map(() => 1);
  const lastX = crew.map(() => 0);
  const props = crew.map((c, i) => {
    const p = document.createElement("span");
    p.className = `prop prop-${i % 3}`;
    p.innerHTML = PROPS[i % 3];
    c.append(p);
    return p;
  });

  const updateReview = (now: number) => {
    const r = review.getBoundingClientRect();
    const v = clamp(-r.top / (r.height - innerHeight));
    const st = stage.getBoundingClientRect();
    const sl = slot.getBoundingClientRect();
    const cw = main.offsetWidth;
    const ch = main.offsetHeight;
    const W = st.width - cw;
    const H = st.height - ch;
    // Same spot as the still frame's CSS: on the report's bottom-left corner.
    const M = [sl.left - st.left - 0.75 * 16, sl.bottom - st.top + 1.25 * 16 - ch];
    const S = [W / 2, H * 0.6];
    review.style.setProperty("--rt", smooth(clamp((v - 0.6) / 0.14)).toFixed(3));
    review.style.setProperty("--st", (clamp((v - 0.74) / 0.06) ** 2).toFixed(3));
    const step = Math.floor(now / 130);

    crew.forEach((c, i) => {
      const path = paths[i].map(([fx, fy]) => [fx * W, fy * H]);
      let [x, y] = M;
      let o = i ? 0 : 1;
      let s = 1;
      let walking = true;
      let prop = 0;
      let ticked = false;
      if (v < 0.08) {
        x = S[0];
        y = lerp(-ch - 40, S[1], backOut(v / 0.08));
        walking = false;
      } else if (v < 0.18) {
        const b = smooth((v - 0.08) / 0.1);
        x = lerp(S[0], path[0][0], b);
        y = lerp(S[1], path[0][1], b);
        if (i) [o, s] = [b, 0.4 + 0.6 * b];
      } else if (v < 0.5) {
        const k = (v - 0.18) / 0.32;
        const seg = Math.min(k * 3, 2.999);
        const j = Math.floor(seg);
        const f = smooth(seg - j);
        const wander = Math.sin(Math.PI * k) * Math.min(W, H) * 0.05;
        x = lerp(path[j][0], path[j + 1][0], f) + Math.sin(now / 760 + phase[i]) * wander;
        y = lerp(path[j][1], path[j + 1][1], f) + Math.sin(now / 470 + phase[i] * 2) * wander * 0.6;
        o = 1;
        prop = clamp(Math.sin(Math.PI * k) * 5);
        ticked = k > 0.35 + (i % 4) * 0.1;
      } else if (v < 0.6) {
        const d = smooth((v - 0.5) / 0.1);
        x = lerp(path[3][0], M[0], d);
        y = lerp(path[3][1], M[1], d);
        const gone = clamp((d - 0.7) / 0.3);
        if (i) [o, s] = [1 - gone, 1 - 0.5 * gone];
        else o = 1;
      } else if (v < 0.82) {
        walking = false;
      } else {
        const g = (v - 0.82) / 0.18;
        x = M[0] + 40 * g;
        y = lerp(M[1], st.height + 20, g * g);
      }
      if (Math.abs(x - lastX[i]) > 0.4) facing[i] = x > lastX[i] ? 1 : -1;
      lastX[i] = x;
      c.style.translate = `${x.toFixed(1)}px ${y.toFixed(1)}px`;
      c.style.scale = `${facing[i] * s} ${s}`;
      c.style.opacity = String(o);
      c.classList.toggle("step", walking && (step + i) % 2 === 1);
      c.classList.toggle("ticked", ticked);
      props[i].style.opacity = String(prop);
    });
  };

  let raf = 0;
  let reviewOn = false;
  const frame = (now: number) => {
    raf = 0;
    updateRail();
    updateWork();
    updateReview(now);
    if (reviewOn) kick(); // the crew keeps scurrying while it is on screen
  };
  const kick = () => {
    if (!raf) raf = requestAnimationFrame(frame);
  };
  addEventListener("scroll", kick, { passive: true });
  addEventListener("resize", kick);

  review.querySelector(".crew")!.append(...crew);
  root.classList.add("is-live");
  new IntersectionObserver(([e]) => {
    reviewOn = e.isIntersecting;
    kick();
  }).observe(review);
  kick();
}
