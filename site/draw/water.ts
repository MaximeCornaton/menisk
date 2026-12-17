import { whileSeen } from "../dom.ts";
import { draw, ink, set } from "./svg.ts";

/** The drawing of a surface, above the box it fills. */
const HEIGHT = 120;
const LEVEL = 84;
/** Water climbs along the edges, and the climb fades as it does in a glass: exponentially. */
const CLIMB = 64;
const FADES_IN = 70;
const SWELL = 6;
const STEP = 12;

/** Height of the water at `x`: what floats there follows it. */
export type LevelAt = (x: number) => number;

function surfaceOf(width: number, time: number, phase: number): LevelAt {
  return (x) => {
    const edge = Math.max(0, Math.min(x, width - x));
    const swell = Math.sin(x / 150 + time / 1300 + phase) + Math.sin(x / 67 - time / 1700) / 2;
    return LEVEL + swell * SWELL - CLIMB * Math.exp(-edge / FADES_IN);
  };
}

function under(levelAt: LevelAt, width: number): string {
  const points: string[] = [];
  for (let x = 0; x < width + STEP; x += STEP) {
    const at = Math.min(x, width);
    points.push(`${at} ${levelAt(at).toFixed(1)}`);
  }
  return `M${points.join("L")}V${HEIGHT}H0Z`;
}

/** Water that fills a box and moves at its surface; `float` places what is in it, at every step. */
export function drawWater(
  box: HTMLElement,
  float?: (behind: SVGGElement) => (levelAt: LevelAt, width: number) => void,
): void {
  const svg = draw("svg", { "aria-hidden": "true", height: HEIGHT });
  svg.classList.add("surface");
  // The far wave and what floats end above the lower edge: only the near wave joins the box.
  const window = { y: -HEIGHT, width: "100%", height: 2 * HEIGHT - 8, style: "overflow: hidden" };
  const behind = draw("g", { transform: `translate(0 ${HEIGHT})` }, draw("svg", window, svg));
  const far = draw("path", { fill: ink("far-wave") }, behind);
  const place = float?.(behind);
  const near = draw("path", { fill: ink("paper") }, svg);
  box.prepend(svg);

  let time = 0;
  const paint = () => {
    const width = box.clientWidth;
    const levelAt = surfaceOf(width, time, 0);
    set(far, { d: under(surfaceOf(width, -time, 2), width), transform: "translate(0 -9)" });
    set(near, { d: under(levelAt, width) });
    place?.(levelAt, width);
  };
  new ResizeObserver(paint).observe(box);
  whileSeen(svg, (elapsed) => {
    time += elapsed;
    paint();
  });
}
