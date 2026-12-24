import { make, whileSeen } from "../kit/dom.ts";
import { onEnd } from "../kit/lifetime.ts";
import { MS_PER_SECOND } from "../kit/motion.ts";
import type { Reel } from "../kit/reel.ts";
import { FAR_PHASE, type LevelAt, swellAt, under } from "./water.ts";

/** A swell of the water of a word is this part of the word long, and turns by one radian in this many milliseconds. */
const SWELL_LENGTH = 0.16;
const SWELL_PACE = 417;
/** The far water stands this part of the digits higher, its waves this part as high as the near ones. */
const FAR_LIFT = 0.05;
const FAR_WAVES = 0.8;
/** Waves, as a part of the height of the digits: at rest, and at most this much more while the water moves. */
const CALM_WAVES = 0.035;
const MOST_WAVES = 0.12;
/** The waves grow with how fast the level moves, by this much, and calm down in this many seconds. */
const WAVES_FROM_SPEED = 0.9;
const WAVES_CALM_IN = 0.55;
/** Below this, the waves are back at rest. */
export const AT_REST = 0.001;
/** What the level is measured on: the digits, 0 at their foot and 1 at their top. */
const DIGITS = "0123456789";

/** Draws a word at a level of water (0 at the foot of its digits, 1 at their top), with waves of a height (a part of
    its digits), at a time (milliseconds: the swells drift with it). */
export type Drawing = (level: number, waves: number, time: number) => void;

/** Where the digits of a word stand in its box, measured on its font: their foot (the baseline) and their top. */
function digitsOf(font: string, boxHeight: number): { foot: number; top: number } {
  const ruler = document.createElement("canvas").getContext("2d");
  if (!ruler) throw new Error("this browser cannot measure text");
  ruler.font = font;
  const {
    fontBoundingBoxAscent: ascent,
    fontBoundingBoxDescent: descent,
    actualBoundingBoxAscent: height,
  } = ruler.measureText(DIGITS);
  // A line holds the box of its font in its middle; the baseline is that far down the box.
  const foot = (boxHeight - ascent - descent) / 2 + ascent;
  return { foot, top: foot - height };
}

/**
 * A word full of water, drawn like the water of the page (draw/water.ts). Its own text is the dry part; two copies of
 * it, in the colours of the water and hidden from readers, are cut to the shape of the swells, the far one behind. It
 * is measured on its font when its size changes, never when it is drawn, as long as `life` lasts.
 */
export function drawLiquid(word: HTMLElement, life: AbortSignal): Drawing {
  const text = word.textContent;
  const copyOf = (name: string) => {
    const copy = make(name, text);
    copy.setAttribute("aria-hidden", "true");
    return copy;
  };
  const far = copyOf("span.wet");
  const near = copyOf("span.wet.near");
  word.classList.add("liquid");
  word.append(far, near);
  let box = { width: 0, height: 0, foot: 0, top: 0 };
  // Dry and calm until the first drawing; drawn again as it was when the word changes size.
  let drawn: Parameters<Drawing> = [0, 0, 0];
  const paint: Drawing = (...now) => {
    drawn = now;
    const [level, waves, time] = now;
    const { width, height, foot, top } = box;
    const depth = foot - top;
    const length = width * SWELL_LENGTH;
    const at = foot - depth * level;
    const surface =
      (lift: number, way: number, phase: number, high: number): LevelAt =>
      (x) =>
        at - lift + swellAt(x, way * time, { length, pace: SWELL_PACE, phase }) * high;
    const cut = (copy: HTMLElement, levelAt: LevelAt) =>
      copy.style.setProperty("clip-path", `path("${under(levelAt, width, height, length)}")`);
    cut(far, surface(depth * FAR_LIFT, -1, FAR_PHASE, depth * waves * FAR_WAVES));
    cut(near, surface(0, 1, 0, depth * waves));
  };
  // The one place that reads the page: when the word changes size (its font has come, the window has changed).
  const sized = new ResizeObserver(() => {
    const { fontStyle, fontWeight, fontSize, fontFamily } = getComputedStyle(word);
    const { clientWidth: width, clientHeight: height } = word;
    box = {
      width,
      height,
      ...digitsOf(`${fontStyle} ${fontWeight} ${fontSize} ${fontFamily}`, height),
    };
    paint(...drawn);
  });
  sized.observe(word);
  onEnd(life, () => sized.disconnect());
  return paint;
}

/** A place of the reel and the level of the water there. */
export type Mark = readonly [position: number, level: number];

/**
 * The level of the water along a reel: it starts at `start` and is at each landing's level when the reel stands
 * there, straight in between. Past the last landing the last stretch goes on, so an overshoot of the reel is one of the
 * water. Without a landing, the water stays where it starts.
 */
export function levelAlong(start: Mark, ...landings: Mark[]): (position: number) => number {
  return (position) => {
    let from = start;
    for (const [index, to] of landings.entries()) {
      if (position <= to[0] || index === landings.length - 1) return between(from, to, position);
      from = to;
    }
    return start[1];
  };
}

function between([fromAt, fromLevel]: Mark, [toAt, toLevel]: Mark, position: number): number {
  const part = (position - fromAt) / (toAt - fromAt);
  return fromLevel * (1 - part) + toLevel * part;
}

/** The water of a reel between two frames: its level, and the energy of its waves. */
export interface Water {
  level: number;
  energy: number;
}

/** The water one frame later, `seconds` after the last: at its new level, its waves grown by how far the level moved
    and calmed by the time gone. */
export function flow({ level, energy }: Water, next: number, seconds: number): Water {
  return {
    level: next,
    energy: energy * Math.exp(-seconds / WAVES_CALM_IN) + Math.abs(next - level) * WAVES_FROM_SPEED,
  };
}

/** Milliseconds until waves of this energy are back at rest, if the level stays. */
export function calmIn(energy: number): number {
  return Math.max(0, WAVES_CALM_IN * Math.log(energy / AT_REST)) * MS_PER_SECOND;
}

/** The values of a reel drawn on a frame: those that can show in its window, within one place of where it stands. */
const IN_SIGHT = 1;

/** The water of a reel, apart from the page: what to do on a frame, and how long until its waves are at rest. */
export interface Flood {
  frame: (elapsed: number) => void;
  calmIn: () => number;
}

/**
 * One body of water seen through every value of a reel. Its level is the reel's position read through `levelAt`, so
 * the water rises only while the reel turns; its waves grow with the speed of the level, then calm down. It is drawn at
 * once, then on each `frame`, in the values that can show. Tells how long until its waves are at rest from time alone:
 * whoever waits for the calm needs no frame drawn.
 */
export function waterOf(
  reel: Pick<Reel, "position">,
  drawings: readonly Drawing[],
  levelAt: (position: number) => number,
): Flood {
  let water: Water = { level: levelAt(reel.position()), energy: 0 };
  let drawnAt = performance.now();
  const draw = (position: number) => {
    const waves = CALM_WAVES + Math.min(MOST_WAVES, water.energy);
    for (const [place, drawing] of drawings.entries())
      if (Math.abs(place - position) <= IN_SIGHT) drawing(water.level, waves, drawnAt);
  };
  draw(reel.position());
  return {
    frame: (elapsed) => {
      const position = reel.position();
      water = flow(water, levelAt(position), elapsed / MS_PER_SECOND);
      // The time of the page, not of this water: another water drawn in its place goes on with the same swells.
      drawnAt = performance.now();
      draw(position);
    },
    calmIn: () => Math.max(0, calmIn(water.energy) - (performance.now() - drawnAt)),
  };
}

/** The water of a reel on the page: drawn on each frame its window (`roll`) is seen, as long as `life` lasts. */
export function flood(
  roll: Element,
  reel: Pick<Reel, "position">,
  drawings: readonly Drawing[],
  levelAt: (position: number) => number,
  life: AbortSignal,
): Pick<Flood, "calmIn"> {
  const water = waterOf(reel, drawings, levelAt);
  whileSeen(roll, water.frame, life);
  return water;
}
