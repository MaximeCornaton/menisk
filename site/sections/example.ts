import { find, make } from "../dom.ts";
import { COMMANDS, type Command, drawCube } from "../draw/cube.ts";
import { draw } from "../draw/svg.ts";
import type { Words } from "../text/words.ts";

interface Group {
  cubes: number;
  /** GB of each, on average. */
  memory: number;
  /** One on top of the other. */
  rows: number;
}

/** Measured on 4,042 commands, for a hundred of them. */
const BIG: Group[] = [
  { cubes: 1, memory: 7.1, rows: 1 },
  { cubes: 1, memory: 4.1, rows: 1 },
  { cubes: 3, memory: 1.9, rows: 2 },
];
const SMALL: Group[] = [
  { cubes: 11, memory: 0.83, rows: 3 },
  { cubes: 84, memory: 0.09, rows: 7 },
];
const PART_OF_BIG = 0.51;
const BIG_NAMES: Command[] = ["build", "tsc", "jest", "vitest", "eslint"];

/** Both drawings have this size and this scale: what looks as big is as big. */
const WIDTH = 500;
const HEIGHT = 236;
const SIDE_OF_ONE_GB = 56;
const GROUND = 186;
/** Between cubes, as a part of their side: the edge of one takes 15 hundredths under it. */
const AIR = 0.12;
const EDGE = 0.15;
/** A name needs room to be read. */
const NAMED_FROM = 50;

export function showExample(words: Words): void {
  const { title, lead, big, small } = words.example;
  find("example").replaceChildren(
    make(
      "div.page",
      make("div.split", make("h2", title), make("p.lead", lead)),
      make(
        "div.halves",
        half(words, BIG, PART_OF_BIG, big, (index) => BIG_NAMES[index] ?? "build"),
        half(words, SMALL, 1 - PART_OF_BIG, small, anyCommand),
      ),
    ),
  );
}

/** How many commands, what part of the memory they take, and the commands themselves. */
function half(
  words: Words,
  groups: Group[],
  part: number,
  what: string,
  nameOf: (index: number) => Command,
): HTMLElement {
  const count = groups.reduce((sum, { cubes }) => sum + cubes, 0);
  const picture = draw("svg", { viewBox: `0 0 ${WIDTH} ${HEIGHT}`, "aria-hidden": "true" });
  const columns = groups.map(({ cubes, rows }) => Math.ceil(cubes / rows));
  const widths = groups.map(
    ({ memory }, index) => (columns[index] ?? 0) * Math.sqrt(memory) * SIDE_OF_ONE_GB * (1 + AIR),
  );
  const gap = (WIDTH - widths.reduce((sum, width) => sum + width, 0)) / (groups.length - 1);

  let left = 0;
  let index = 0;
  groups.forEach(({ cubes, memory, rows }, group) => {
    const side = Math.sqrt(memory) * SIDE_OF_ONE_GB;
    const pitch = side * (1 + AIR);
    for (let i = 0; i < cubes; i++) {
      const x = left + Math.floor(i / rows) * pitch + side / 2;
      const y = GROUND - side * EDGE - (i % rows) * pitch - side / 2;
      drawCube(nameOf(index++), { x, y, side }, picture, side > NAMED_FROM);
    }
    const weight = `${cubes > 1 ? `${cubes} × ` : ""}${words.gigabytes(memory, 2)}`;
    draw("text", { x: left, y: GROUND + 34 }, picture).textContent = weight;
    left += (widths[group] ?? 0) + gap;
  });

  return make(
    "div.half",
    make("p.count", make("b", String(count)), what),
    picture,
    make("p.part", make("b", words.percent(part)), words.example.part),
  );
}

/** Every hue in turn, never two of the same side by side. */
function anyCommand(index: number): Command {
  return COMMANDS[(index * 3 + Math.floor(index / 5)) % COMMANDS.length] ?? "build";
}
