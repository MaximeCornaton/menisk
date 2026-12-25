import { whileSeen } from "../kit/dom.ts";
import { onEnd } from "../kit/lifetime.ts";
import { draw, ink, set } from "../kit/svg.ts";

/** The drawing of a surface, above the box it fills. */
const HEIGHT = 120;
const LEVEL = 84;
/** Water climbs along the edges, and the climb fades as it does in a glass: exponentially. */
const CLIMB = 64;
const FADES_IN = 70;
const SWELL_HEIGHT = 6;
/** The window of the far wave ends this far above the lower edge of the drawing. */
const WINDOW_SHORT = 8;
/** The far wave stands this much higher than the near one. */
const FAR_RISE = 9;
const PAGE_SWELL = { length: 150, pace: 1300 };

/** Height of the water at `x`: what floats there follows it. */
export type LevelAt = (x: number) => number;

/** A swell turns by one radian every `length` along x and every `pace` milliseconds. */
interface Swell {
  length: number;
  pace: number;
  phase: number;
}
/** The second swell, against the first: this much shorter and this much slower, and half as high. */
const SHORTER = 0.45;
const SLOWER = 1.3;
/** The far water of a drawing drifts the other way, this much ahead. */
export const FAR_PHASE = 2;

/**
 * Water in motion, the one drawing of it on the site: two swells that drift against each other. A negative time drifts
 * the other way. Returns how far above or under its level the water is, from -1.5 to 1.5.
 */
export function swellAt(x: number, time: number, { length, pace, phase }: Swell): number {
  const first = Math.sin(x / length + time / pace + phase);
  return first + Math.sin(x / (length * SHORTER) - time / (pace * SLOWER)) / 2;
}

/** Points of the outline along one length of a swell: enough for it to look round. */
const POINTS_PER_LENGTH = 12;

/** The outline of the water under a surface, from 0 to `width`, down to `bottom`: points as close as its swells,
    `length` long, need. */
export function under(levelAt: LevelAt, width: number, bottom: number, length: number): string {
  const step = length / POINTS_PER_LENGTH;
  const points: string[] = [];
  for (let x = 0; x < width + step; x += step) {
    const at = Math.min(x, width);
    points.push(`${at.toFixed(1)} ${levelAt(at).toFixed(1)}`);
  }
  return `M${points.join("L")}V${bottom}H0Z`;
}

function surfaceOf(width: number, time: number, phase: number): LevelAt {
  return (x) => {
    const edge = Math.max(0, Math.min(x, width - x));
    const swell = swellAt(x, time, { ...PAGE_SWELL, phase });
    return LEVEL + swell * SWELL_HEIGHT - CLIMB * Math.exp(-edge / FADES_IN);
  };
}

/** Water that fills a box and moves at its surface, as long as `life` lasts; `float` places what is in it, at every step. */
export function drawWater(
  box: HTMLElement,
  life: AbortSignal,
  float?: (behind: SVGGElement) => (levelAt: LevelAt, width: number) => void,
): void {
  const svg = draw("svg", { "aria-hidden": "true", height: HEIGHT });
  svg.classList.add("surface");
  // The far wave and what floats end above the lower edge: only the near wave joins the box.
  const window = { y: -HEIGHT, height: 2 * HEIGHT - WINDOW_SHORT, class: "swell-window" };
  const behind = draw("g", { transform: `translate(0 ${HEIGHT})` }, draw("svg", window, svg));
  const farWave = draw("path", { fill: ink("far-wave") }, behind);
  const place = float?.(behind);
  const near = draw("path", { fill: ink("paper") }, svg);
  box.prepend(svg);

  let time = 0;
  let width = 0;
  const paint = () => {
    const levelAt = surfaceOf(width, time, 0);
    const far = under(surfaceOf(width, -time, FAR_PHASE), width, HEIGHT, PAGE_SWELL.length);
    set(farWave, { d: far, transform: `translate(0 ${-FAR_RISE})` });
    set(near, { d: under(levelAt, width, HEIGHT, PAGE_SWELL.length) });
    place?.(levelAt, width);
  };
  // The page is read when the box changes size, never when it is drawn.
  const sized = new ResizeObserver(() => {
    width = box.clientWidth;
    paint();
  });
  sized.observe(box);
  onEnd(life, () => sized.disconnect());
  whileSeen(
    svg,
    (elapsed) => {
      time += elapsed;
      paint();
    },
    life,
  );
}
