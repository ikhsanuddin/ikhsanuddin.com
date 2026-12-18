// Clawd, read off the Claude Code banner (▐▛███▜▌ / ▝▜█████▛▘ / ▘▘ ▝▝): one unit per quadrant
// pixel, 1 wide by 2 tall like half a terminal cell. Shared by the Review story and the experience trail.
export const CLAWD_ORANGE = "#d77757";

// Two walking frames: the four legs shuffle one unit.
const LEGS = [
  [4, 6, 11, 13],
  [5, 7, 10, 12],
];

export function clawdSVG(frame = 0, color = CLAWD_ORANGE, eye = "#1a1a1a"): string {
  const r = (x: number, y: number, w: number, fill = color) =>
    `<rect x="${x}" y="${y}" width="${w}" height="2" fill="${fill}"/>`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="1 0 16 10" shape-rendering="crispEdges" aria-hidden="true">` +
    r(3, 0, 12) +
    r(3, 2, 12) +
    r(5, 2, 1, eye) +
    r(12, 2, 1, eye) +
    r(1, 4, 16) +
    r(3, 6, 12) +
    LEGS[frame % 2].map((x) => r(x, 8, 1)).join("") +
    `</svg>`
  );
}
