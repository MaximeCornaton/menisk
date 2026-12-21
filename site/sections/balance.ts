import type { Part } from "../arrival.ts";
import { seen, whileSeen } from "../dom.ts";
import { COMMANDS, type Command, drawCube } from "../draw/cube.ts";
import { draw, ink, set } from "../draw/svg.ts";
import { wait } from "../lifetime.ts";
import { BIG, type Group, memoryIn, SMALL } from "../measured.ts";
import { MS_PER_SECOND } from "../motion.ts";

const BIG_NAMES: Command[] = ["build", "tsc", "jest", "vitest", "eslint"];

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
const SIDE_OF_ONE_GB = 52;
const AIR = 0.12;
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
const BEAM_STEP = MS_PER_SECOND / BEAM_STEPS_A_SECOND;
const BEAM_PULL = 0.02;
const BEAM_KEEPS = 0.9;
/** The beam is still within this many degrees of where it goes, moving less than this many degrees a step. */
const STILL_LEAN = 0.01;
const STILL_SPEED = 0.01;
/** The commands start to fall as soon as any of the drawing is on the screen. */
const FALLS_WHEN_SEEN = { threshold: 0 };

/** The beam at a moment of its arrival: milliseconds since it began, its lean in degrees, and its speed in degrees a
    step. */
interface Beam {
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

interface Cube {
  node: SVGGElement;
  memory: number;
  lands: number;
}

/** A pile on a plate, its middle at 0 and its floor at 0. */
function pile(
  plate: Element,
  groups: readonly Group[],
  side: 0 | 1,
  nameOf: (i: number) => Command,
): Cube[] {
  const pitchOf = (memory: number) => Math.sqrt(memory) * SIDE_OF_ONE_GB * (1 + AIR);
  const widths = groups.map(({ cubes, rows, memory }) => Math.ceil(cubes / rows) * pitchOf(memory));
  const gap = 18;
  const total = widths.reduce((sum, width) => sum + width, gap * (groups.length - 1));
  const count = groups.reduce((sum, { cubes }) => sum + cubes, 0);
  const load = LOADS[side];
  const cubes: Cube[] = [];
  let left = -total / 2;
  groups.forEach(({ cubes: n, memory, rows }, group) => {
    const size = Math.sqrt(memory) * SIDE_OF_ONE_GB;
    const pitch = pitchOf(memory);
    for (let i = 0; i < n; i++) {
      const x = left + Math.floor(i / rows) * pitch + size / 2;
      const y = -size * (EDGE + 0.5) - (i % rows) * pitch;
      const holder = draw("g", {}, plate);
      drawCube(nameOf(cubes.length), { x, y, side: size }, holder, size > NAMED_FROM);
      const lands = load.from + FALLS_FOR + (cubes.length / count) * load.lasts;
      cubes.push({ node: holder, memory, lands });
    }
    left += (widths[group] ?? 0) + gap;
  });
  return cubes;
}

/** Five commands on one side, ninety-five on the other: the beam leans by what each side weighs. They fall on the plates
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
  const five = plateAt(-1);
  const others = plateAt(1);
  const plates = [five, others];
  const loads = [
    pile(five.plate, BIG, 0, (i) => BIG_NAMES[i] ?? "build"),
    pile(others.plate, SMALL, 1, anyCommand),
  ];
  const half = (memoryIn(BIG) + memoryIn(SMALL)) / 2;

  const weightOn = (cubes: Cube[], time: number) =>
    cubes.reduce((sum, { memory, lands }) => sum + (lands <= time ? memory : 0), 0);
  /** Where the beam goes at a time: it leans by what each side weighs then. */
  const wantedAt = (time: number) => {
    const [left = [], right = []] = loads;
    return ((weightOn(right, time) - weightOn(left, time)) / half) * LEANS;
  };
  const lastLanding = Math.max(...loads.flat().map(({ lands }) => lands));
  const still = ({ time, lean, speed }: Beam) =>
    time > lastLanding &&
    Math.abs(wantedAt(time) - lean) < STILL_LEAN &&
    Math.abs(speed) < STILL_SPEED;
  // It opens with empty plates and the beam level, and comes to rest at a time known in advance.
  const opening: Beam = { time: 0, lean: 0, speed: 0 };
  let rest = opening;
  while (!still(rest)) rest = stepOf(rest, wantedAt);
  let beam = opening;

  /** Draws the beam as it stands, and the cubes as they fall at `time`: the time of the page, which the steps of the
      beam follow within one step. */
  function paint(time: number): void {
    const { lean } = beam;
    set(beamShape, { transform: `translate(${x} ${y}) rotate(${lean.toFixed(3)})` });
    set(needle, { transform: `translate(${x} ${y}) rotate(${(lean * NEEDLE_GAIN).toFixed(2)})` });
    const drop = Math.sin((lean * Math.PI) / 180) * ARM;
    for (const { plate, way } of plates) {
      set(plate, { transform: `translate(${x + way * ARM} ${(PLATE + way * drop).toFixed(2)})` });
    }
    for (const { node, lands } of loads.flat()) {
      const left = Math.min(1, Math.max(0, (lands - time) / FALLS_FOR));
      const height = FALLS_FROM * (1 - (1 - left) ** 2);
      set(node, { transform: `translate(0 ${-height.toFixed(1)})`, opacity: left === 1 ? 0 : 1 });
    }
  }

  return {
    svg,
    arrival: {
      async play(signal) {
        paint(opening.time);
        await seen(svg, signal, FALLS_WHEN_SEEN);
        // The frames draw the steps the time has made; the arrival ends when the beam is at rest, by time alone.
        let owed = 0;
        whileSeen(
          svg,
          (elapsed) => {
            owed += elapsed;
            for (; owed >= BEAM_STEP; owed -= BEAM_STEP) beam = stepOf(beam, wantedAt);
            paint(beam.time + owed);
          },
          signal,
        );
        await wait(rest.time, signal);
      },
      end() {
        const ever = Number.POSITIVE_INFINITY;
        beam = { time: ever, lean: wantedAt(ever), speed: 0 };
        paint(ever);
      },
    },
  };
}

/** Every hue in turn, never two of the same side by side. */
function anyCommand(index: number): Command {
  return COMMANDS[(index * 3 + Math.floor(index / 5)) % COMMANDS.length] ?? "build";
}
