import { SECOND } from "../../src/domain/units.ts";

import { COMMANDS, type Command, drawCube } from "../draw/cube.ts";
import type { Part } from "../kit/arrival.ts";
import { seen, whileSeen } from "../kit/dom.ts";
import { wait } from "../kit/lifetime.ts";
import { draw, ink, set } from "../kit/svg.ts";
import { BIG, cubesIn, type Group, MEMORY_MEASURED, SMALL } from "../measured.ts";

/** Units of the drawing. */
const WIDTH = 1100;
const HEIGHT = 404;
/** Nothing stands higher: only what falls comes from above. */
const TOP = 40;
const PIVOT = { x: WIDTH / 2, y: 306 };
const ARM = 290;
/** Top of both plates when they weigh the same. */
const PLATE = 236;
const PLATE_HALF = 245;
const AIR = 0.12;
/** Units between two groups of a pile. */
const GAP = 18;
/** The room of a pile: as wide as its plate, and from the plate to the top of the drawing. */
export const PILE_ROOM = { half: PLATE_HALF, height: PLATE - TOP };
/** The edge of a cube takes 15 hundredths of its side under it. */
const EDGE = 0.15;
const NAMED_FROM = 42;

/** Milliseconds: when each side starts to load, how long it takes, how long a cube falls. */
const LOADS = [
  { from: 200, lasts: 1300 },
  { from: 1900, lasts: 1700 },
] as const;
const FALLS_FOR = 420;
const FALLS_FROM = 300;
/** Degrees of the beam when everything is on one side. */
const LEANS = 9;
/** The needle turns this many times as far as the beam. */
const NEEDLE_GAIN = 7;
/**
 * The beam is a spring, moved in this many steps a second: each step it is pulled by this part of
 * the way to where it goes, and keeps this part of its speed. Stepped in time, it moves the same on any screen, and
 * when it comes to rest is known in advance.
 */
const BEAM_STEPS_A_SECOND = 60;
const BEAM_STEP = SECOND / BEAM_STEPS_A_SECOND;
const BEAM_PULL = 0.02;
const BEAM_KEEPS = 0.9;
/** The beam is still within this many degrees of where it goes, moving less than this many degrees a step. */
const STILL_LEAN = 0.01;
const STILL_SPEED = 0.01;
/** The commands start to fall as soon as any of the drawing is on the screen. */
const FALLS_WHEN_SEEN = { threshold: 0 };

/** The beam at a moment of its arrival: milliseconds since it began, its lean in degrees, and its speed in degrees a
    step. */
export interface Beam {
  time: number;
  lean: number;
  speed: number;
}

/** The beam one step later, pulled towards `wanted`, the lean it goes to at that time. */
function stepOf({ time, lean, speed }: Beam, wanted: (time: number) => number): Beam {
  const at = time + BEAM_STEP;
  const next = (speed + (wanted(at) - lean) * BEAM_PULL) * BEAM_KEEPS;
  return { time: at, lean: lean + next, speed: next };
}

/** A cube of a pile: its memory, when it lands (milliseconds since the balance began), and where it stands on its
    plate, its middle at 0 and its floor at 0. */
export interface Placed {
  memory: number;
  lands: number;
  x: number;
  y: number;
  size: number;
}
/** A cube as the beam weighs it. */
type Landing = Pick<Placed, "memory" | "lands">;

/** A group of cubes is stacked about as high as it is wide, never higher. */
const rowsOf = ({ cubes }: Group): number => Math.floor(Math.sqrt(cubes));

/** How wide a group stands on its plate with the space after each column, at a scale of one: its width is this times
    the scale. */
const widthOfOne = (group: Group): number =>
  Math.ceil(group.cubes / rowsOf(group)) * Math.sqrt(group.memory) * (1 + AIR);

/** Units of the side of a cube of one GB, so that this pile holds in its room. */
function scaleThatHolds(groups: readonly Group[]): number {
  let across = 0;
  let up = 0;
  for (const group of groups) {
    across += widthOfOne(group);
    const stacked = 1 + EDGE + (rowsOf(group) - 1) * (1 + AIR);
    up = Math.max(up, Math.sqrt(group.memory) * stacked);
  }
  const gaps = GAP * (groups.length - 1);
  return Math.min((2 * PILE_ROOM.half - gaps) / across, PILE_ROOM.height / up);
}

/** The pile of a side, in the order its cubes land: the side starts to load at its time, its cubes one after the
    other. */
function pileOf(groups: readonly Group[], scale: number, side: 0 | 1): Placed[] {
  const widths = groups.map((group) => widthOfOne(group) * scale);
  const total = widths.reduce((sum, width) => sum + width, GAP * (groups.length - 1));
  const count = cubesIn(groups);
  const load = LOADS[side];
  const placed: Placed[] = [];
  let left = -total / 2;
  groups.forEach((group, at) => {
    const { cubes, memory } = group;
    const rows = rowsOf(group);
    const size = Math.sqrt(memory) * scale;
    const pitch = size * (1 + AIR);
    for (let i = 0; i < cubes; i++) {
      placed.push({
        memory,
        size,
        x: left + Math.floor(i / rows) * pitch + size / 2,
        y: -size * (EDGE + 0.5) - (i % rows) * pitch,
        lands: load.from + FALLS_FOR + (placed.length / count) * load.lasts,
      });
    }
    left += (widths[at] ?? 0) + GAP;
  });
  return placed;
}

/** The two piles, at one scale for both, so that the area of a cube says its memory on either plate. */
export function pilesOf(big: readonly Group[], small: readonly Group[]): [Placed[], Placed[]] {
  const scale = Math.min(scaleThatHolds(big), scaleThatHolds(small));
  return [pileOf(big, scale, 0), pileOf(small, scale, 1)];
}

/** Draws a pile on its plate: each cube in a holder of its own, which falls. */
function drawPile(plate: Element, placed: readonly Placed[]): (Placed & { node: SVGGElement })[] {
  return placed.map((cube, index) => {
    const node = draw("g", {}, plate);
    const { x, y, size } = cube;
    drawCube(anyCommand(index), { x, y, side: size }, node, size > NAMED_FROM);
    return { ...cube, node };
  });
}

/** The balance as it weighs, apart from its drawing: where the beam goes at a time, and the beam at rest. */
export interface Weighing {
  wantedAt: (time: number) => number;
  rest: Beam;
}

/** The beam at its opening: plates empty, level and still. */
const OPENING: Beam = { time: 0, lean: 0, speed: 0 };

/** How the beam weighs two sides: it leans by what each side holds at a time, as a part of `total`, the memory of all
    the cubes; it comes to rest at a time known in advance. */
export function weighingOf(
  [left, right]: readonly [readonly Landing[], readonly Landing[]],
  total: number,
): Weighing {
  const weightOn = (cubes: readonly Landing[], time: number) =>
    cubes.reduce((sum, { memory, lands }) => sum + (lands <= time ? memory : 0), 0);
  const wantedAt = (time: number) =>
    ((weightOn(right, time) - weightOn(left, time)) / (total / 2)) * LEANS;
  const lastLanding = Math.max(...[...left, ...right].map(({ lands }) => lands));
  const still = ({ time, lean, speed }: Beam) =>
    time > lastLanding &&
    Math.abs(wantedAt(time) - lean) < STILL_LEAN &&
    Math.abs(speed) < STILL_SPEED;
  let rest = OPENING;
  while (!still(rest)) rest = stepOf(rest, wantedAt);
  return { wantedAt, rest };
}

/** Draws the beam as it stands, and the cubes as they fall at `time`. */
export type Paint = (beam: Beam, time: number) => void;

/**
 * The beam comes to rest: on each frame `frames` gives it, it moves by the steps the time has made, and it is painted
 * at the time of the page, which those steps follow within one step. Resolves when it is at rest, by time alone: with
 * no frame drawn, it still ends.
 */
export async function weigh(
  { wantedAt, rest }: Weighing,
  paint: Paint,
  frames: (frame: (elapsed: number) => void) => void,
  signal: AbortSignal,
): Promise<void> {
  let beam = OPENING;
  let owed = 0;
  frames((elapsed) => {
    owed += elapsed;
    for (; owed >= BEAM_STEP; owed -= BEAM_STEP) beam = stepOf(beam, wantedAt);
    paint(beam, beam.time + owed);
  });
  await wait(rest.time, signal);
}

/** The biggest commands on one side, all the others on the other: the beam leans by what each side weighs. They fall on the plates
    as it comes in; shown as it ends, all of them are there and the beam leans. */
export function drawBalance(): { svg: SVGSVGElement; arrival: Part } {
  const svg = draw("svg", { viewBox: `0 ${TOP} ${WIDTH} ${HEIGHT - TOP}`, "aria-hidden": "true" });
  const floor = HEIGHT - 22;
  draw("ellipse", { cx: PIVOT.x, cy: floor + 8, rx: 190, ry: 11, fill: ink("glass") }, svg);

  const beamShape = draw("g", {}, svg);
  const bar = { x: -ARM - 12, y: -9, width: 2 * ARM + 24, height: 18, rx: 9 };
  draw("rect", { ...bar, y: -4, fill: ink("deep") }, beamShape);
  draw("rect", { ...bar, fill: ink("water") }, beamShape);

  const { x, y } = PIVOT;
  const foot = `M${x - 34} ${y}H${x + 34}L${x + 92} ${floor - 14}Q${x + 96} ${floor} ${x + 80} ${floor}H${x - 80}Q${x - 96} ${floor} ${x - 92} ${floor - 14}Z`;
  draw("path", { d: foot, fill: ink("glass-3"), transform: "translate(5 7)" }, svg);
  draw("path", { d: foot, fill: ink("glass-2") }, svg);
  draw("circle", { cx: x, cy: y, r: 46, fill: ink("glass-2") }, svg);
  draw("circle", { cx: x, cy: y, r: 34, fill: ink("paper") }, svg);
  for (const mark of [-60, -30, 0, 30, 60]) {
    const tick = { d: "M0-30V-24", stroke: ink("soft"), "stroke-width": 2 };
    draw("path", { ...tick, transform: `translate(${x} ${y}) rotate(${mark})` }, svg);
  }
  const needle = draw("path", { d: "M-3 4L0-22L3 4Z", fill: ink("orange") }, svg);
  draw("circle", { cx: x, cy: y, r: 5, fill: ink("ink") }, svg);

  const plateAt = (way: -1 | 1) => {
    const plate = draw("g", {}, svg);
    draw("rect", { x: -7, y: 6, width: 14, height: 68, rx: 4, fill: ink("glass-3") }, plate);
    const dish = { x: -PLATE_HALF, width: 2 * PLATE_HALF, height: 16, rx: 8 };
    draw("rect", { ...dish, y: 5, fill: ink("glass-3") }, plate);
    draw("rect", { ...dish, y: 0, fill: ink("glass-2") }, plate);
    return { plate, way };
  };
  const bigPlate = plateAt(-1);
  const smallPlate = plateAt(1);
  const plates = [bigPlate, smallPlate];
  const [big, small] = pilesOf(BIG, SMALL);
  const cubes = [...drawPile(bigPlate.plate, big), ...drawPile(smallPlate.plate, small)];
  const weighing = weighingOf([big, small], MEMORY_MEASURED);

  const paint: Paint = ({ lean }, time) => {
    set(beamShape, { transform: `translate(${x} ${y}) rotate(${lean.toFixed(3)})` });
    set(needle, { transform: `translate(${x} ${y}) rotate(${(lean * NEEDLE_GAIN).toFixed(2)})` });
    const drop = Math.sin((lean * Math.PI) / 180) * ARM;
    for (const { plate, way } of plates) {
      set(plate, { transform: `translate(${x + way * ARM} ${(PLATE + way * drop).toFixed(2)})` });
    }
    for (const { node, lands } of cubes) {
      const left = Math.min(1, Math.max(0, (lands - time) / FALLS_FOR));
      const height = FALLS_FROM * (1 - (1 - left) ** 2);
      set(node, { transform: `translate(0 ${-height.toFixed(1)})`, opacity: left === 1 ? 0 : 1 });
    }
  };

  return {
    svg,
    arrival: {
      async play(signal) {
        paint(OPENING, OPENING.time);
        await seen(svg, signal, FALLS_WHEN_SEEN);
        await weigh(weighing, paint, (frame) => whileSeen(svg, frame, signal), signal);
      },
      end() {
        const ever = Number.POSITIVE_INFINITY;
        paint({ time: ever, lean: weighing.wantedAt(ever), speed: 0 }, ever);
      },
    },
  };
}

/** Every hue in turn, never two of the same side by side. */
function anyCommand(index: number): Command {
  return COMMANDS[(index * 3 + Math.floor(index / 5)) % COMMANDS.length] ?? "build";
}
