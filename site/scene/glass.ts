import { writeText } from "../dom.ts";
import { draw, ink, set } from "../draw/svg.ts";

/** The glass, seen a little from above. It is 16 GB of memory, and the water is what is taken. */
export const CENTRE = 190;
export const RIM = 154;
export const FOOT = 390;
export const RIM_HALF = 124;
const FOOT_HALF = 96;
const WALL = 11;
const FLOOR = FOOT - 20;
/** Height of one GB. */
const GB = 12.5;
export const levelOf = (memory: number) => FLOOR - memory * GB;
const memoryAt = (level: number) => (FLOOR - level) / GB;
/** Where the reading is written, left of the glass. */
const READING_END = 26;
/** Where a graduation's number stands, from the end of its tick: at its right, its baseline a little below the tick. */
const NUMBER = { x: 17, y: 4.5 };
/** The shadow of the glass, as wide as its rim: how far below its foot and at the right of its middle, and how flat. */
export const SHADOW_DROP = 13;
const SHADOW = { shift: 10, flat: 12 };
/** Where the text of the reading starts, and how far its baseline is below the level it reads. */
const READING_X = -54;
const READING_BASELINE = 6.5;
/** How far water climbs along the glass: the meniscus. */
const CLIMB = 7;

export const halfAt = (y: number) =>
  FOOT_HALF + ((RIM_HALF - FOOT_HALF) * (FOOT - y)) / (FOOT - RIM);

function tub(top: number, bottom: number, inset: number, topRound: number, bottomRound: number) {
  const a = halfAt(top) - inset;
  const b = halfAt(bottom) - inset;
  const [left, right] = [CENTRE - b, CENTRE + b];
  const low = bottom + bottomRound * 0.62;
  return `M${CENTRE - a} ${top}L${left + 3} ${bottom - 8}Q${left + 4} ${bottom + 3} ${left + 20} ${low}A${b} ${bottomRound} 0 0 0 ${right - 20} ${low}Q${right - 4} ${bottom + 3} ${right - 3} ${bottom - 8}L${CENTRE + a} ${top}A${a} ${topRound} 0 0 1 ${CENTRE - a} ${top}Z`;
}

export interface Glass {
  /** Where to put what floats: the water covers it. */
  inside: SVGGElement;
  /** In front of the water. */
  bubbles: SVGGElement;
  /** In front of everything. */
  outside: SVGGElement;
  /** Water up to `level`, and the ring a fall leaves on it: 0 when it is born, 1 when it is gone. */
  pour: (level: number, ring: number) => void;
  /** Writes the reading in the language of the page. */
  read: (written: (memory: number) => string) => void;
}

/** Graduations, one every 4 GB. Only those under what floats have their number: a cube would hide it. */
function drawMarks(marks: number[], numbered: boolean, svg: Element, scale = 1): void {
  for (const mark of marks) {
    const [x, y] = [CENTRE - halfAt(levelOf(mark)) + WALL + 8, levelOf(mark)];
    const fine = { stroke: ink("ink"), "stroke-width": 1.5, opacity: 0.5 };
    draw("path", { d: `M${x} ${y}h12`, ...fine }, svg);
    if (!numbered) continue;
    const number = {
      x: x + NUMBER.x,
      y: y + NUMBER.y,
      fill: ink("ink"),
      opacity: 0.7,
      class: "glass-number",
    };
    writeText(draw("text", number, svg), String(mark * scale));
  }
}

/** `scale`: how many times 16 GB the glass stands for. */
export function drawGlass(svg: Element, scale: number): Glass {
  const round = { "stroke-linecap": "round" };
  const shadow = {
    cx: CENTRE + SHADOW.shift,
    cy: FOOT + SHADOW_DROP,
    rx: RIM_HALF,
    ry: SHADOW.flat,
  };
  draw("ellipse", { ...shadow, fill: ink("glass") }, svg);
  draw("path", { d: tub(RIM, FOOT, 0, 20, 17), fill: ink("glass-2") }, svg);
  draw("ellipse", { cx: CENTRE, cy: RIM, rx: RIM_HALF, ry: 20, fill: ink("glass-2") }, svg);
  draw("path", { d: tub(RIM, FLOOR, WALL, 14, 13), fill: ink("glass") }, svg);
  const mouth = { cx: CENTRE, cy: RIM, rx: RIM_HALF - WALL, ry: 14, fill: ink("glass") };
  draw("ellipse", mouth, svg);

  const surface = draw("path", { fill: ink("sky") }, svg);
  const ripple = { cx: CENTRE, fill: "none", stroke: ink("glass"), "stroke-width": 2.5 };
  const ringShape = draw("ellipse", ripple, svg);
  drawMarks([12, 16], false, svg);
  const inside = draw("g", {}, svg);
  const water = draw("path", { fill: ink("water"), opacity: 0.78 }, svg);
  const shade = draw("path", { fill: ink("deep"), opacity: 0.5 }, svg);
  const lip = draw("path", { fill: "none", stroke: ink("sky"), "stroke-width": 3, ...round }, svg);
  const bubbles = draw("g", {}, svg);
  drawMarks([4, 8], true, svg, scale);

  const right = CENTRE + FOOT_HALF;
  const side = `M${CENTRE + RIM_HALF} ${RIM}L${right - 3} ${FOOT - 8}Q${right - 4} ${FOOT + 3} ${right - 20} ${FOOT + 10.5}Q${right - 30} ${FOOT + 14} ${right - 38} ${FOOT + 15}L${right - 34} ${FOOT - 9}Q${right - 16} ${FOOT - 14} ${right - 12} ${FOOT - 28}L${CENTRE + RIM_HALF - WALL} ${RIM}Z`;
  draw("path", { d: side, fill: ink("glass-3") }, svg);
  const [outer, inner] = [RIM_HALF, RIM_HALF - WALL];
  const front = `M${CENTRE - outer} ${RIM}A${outer} 20 0 0 0 ${CENTRE + outer} ${RIM}L${CENTRE + inner} ${RIM}A${inner} 14 0 0 1 ${CENTRE - inner} ${RIM}Z`;
  draw("path", { d: front, fill: ink("shine"), opacity: 0.85 }, svg);
  const outside = draw("g", {}, svg);
  const pointer = draw("path", { stroke: ink("ink"), "stroke-width": 1.5 }, svg);
  const reading = draw("text", { x: READING_X, fill: ink("ink"), class: "glass-reading" }, svg);
  let written: (memory: number) => string = String;

  function pour(level: number, ring: number): void {
    const half = halfAt(level) - WALL;
    const [l, r, top] = [CENTRE - half, CENTRE + half, level - CLIMB];
    const [floorLeft, floorRight] = [CENTRE - FOOT_HALF + WALL, CENTRE + FOOT_HALF - WALL];
    const near = `C${l + 3} ${level + 5} ${l + 22} ${level + 12} ${CENTRE} ${level + 12.5}S${r - 3} ${level + 5} ${r} ${top}`;
    const line = `M${l} ${top}${near}`;
    set(surface, {
      d: `${line}C${r - 8} ${level - 9} ${r - 40} ${level - 13} ${CENTRE} ${level - 13}S${l + 8} ${level - 9} ${l} ${top}Z`,
    });
    set(lip, { d: line });
    set(water, {
      d: `${line}L${floorRight - 3} ${FLOOR - 8}Q${floorRight - 4} ${FLOOR + 3} ${floorRight - 20} ${FLOOR + 8}A${FOOT_HALF - WALL} 13 0 0 1 ${floorLeft + 20} ${FLOOR + 8}Q${floorLeft + 4} ${FLOOR + 3} ${floorLeft + 3} ${FLOOR - 8}Z`,
    });
    set(shade, {
      d: `M${r} ${top}L${floorRight - 3} ${FLOOR - 8}Q${floorRight - 4} ${FLOOR + 3} ${floorRight - 20} ${FLOOR + 8}L${floorRight - 32} ${FLOOR + 10.5}L${r - 36} ${level + 9.5}Q${r - 5} ${level + 5} ${r} ${top}Z`,
    });
    // A glass that says nothing of its level draws no line to it either.
    const said = written(memoryAt(level) * scale);
    set(pointer, { d: said ? `M${READING_END} ${level}H${CENTRE - halfAt(level) - 6}` : "" });
    set(reading, { y: level + READING_BASELINE });
    writeText(reading, said);
    set(ringShape, {
      cy: level,
      rx: Math.max(1, half * ring * 0.92),
      ry: Math.max(0.5, 10 * ring),
      opacity: (1 - ring) * 0.9,
    });
  }
  const read = (by: (memory: number) => string) => {
    written = by;
  };
  return { inside, bubbles, outside, pour, read };
}
