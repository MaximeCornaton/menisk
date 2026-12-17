import { find, make } from "../dom.ts";
import { COMMANDS, type Command, drawCube } from "../draw/cube.ts";
import { draw, ink, set } from "../draw/svg.ts";
import type { Words } from "../text/words.ts";

interface Group {
  cubes: number;
  /** GB of each, on average. */
  memory: number;
  /** One on top of the other: chosen so that every group is about as high as the first. */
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

/** Between cubes, as a part of their side. */
const AIR = 0.12;
const NARROW = 700;
/** Under each group, below the edge of its cubes: what they weigh. */
const LABEL = 44;
/** A name needs room to be read. */
const NAMED_FROM = 50;

export function showExample(words: Words): void {
  const { title, lead, crowd, big, small } = words.example;
  const picture = draw("svg", { role: "img", "aria-label": crowd });
  const shares = make(
    "div.shares",
    share(words.percent(PART_OF_BIG), big),
    share(words.percent(1 - PART_OF_BIG), small),
  );
  const stage = make("div.crowd", picture, shares);
  find("example").replaceChildren(
    make("div.page", make("div.split", make("h2", title), make("p.lead", lead)), stage),
  );
  written = words.gigabytes;
  watched.disconnect();
  watched.observe(stage);
}

const share = (part: string, what: string) => make("div.measure", make("b.figure", part), what);

let written: Words["gigabytes"] = String;
const watched = new ResizeObserver(([entry]) => {
  if (entry) arrange(entry.target as HTMLElement, entry.contentRect.width);
});

/** Width of a group when one GB is a cube of side 1. */
function widthOf({ cubes, memory, rows }: Group): number {
  return Math.ceil(cubes / rows) * Math.sqrt(memory) * (1 + AIR);
}

function arrange(stage: HTMLElement, width: number): void {
  const picture = stage.querySelector("svg");
  if (!picture) return;
  const narrow = width < NARROW;
  const gap = narrow ? 16 : 36;
  const lines = narrow ? [BIG, SMALL] : [[...BIG, ...SMALL]];
  // The edge of the last cube needs a few pixels more.
  const scale = Math.min(
    ...lines.map(
      (line) =>
        (width - gap * (line.length - 1) - 6) /
        line.reduce((sum, group) => sum + widthOf(group), 0),
    ),
  );
  const height = Math.sqrt(7.1) * (1 + AIR) * scale;

  picture.replaceChildren();
  let floor = 0;
  let name = 0;
  for (const line of lines) {
    floor += height;
    let left = 0;
    for (const group of line) {
      const side = Math.sqrt(group.memory) * scale;
      const pitch = side * (1 + AIR);
      for (let i = 0; i < group.cubes; i++) {
        const x = left + Math.floor(i / group.rows) * pitch + side / 2;
        const y = floor - (i % group.rows) * pitch - side / 2;
        const command = BIG_NAMES[name] ?? anyCommand(name);
        drawCube(command, { x, y, side }, picture, side > NAMED_FROM);
        name++;
      }
      const weight = `${group.cubes > 1 ? `${group.cubes} × ` : ""}${written(group.memory, 2)}`;
      const label = { x: left, y: floor + LABEL, "font-size": 14, fill: ink("soft") };
      draw("text", label, picture).textContent = weight;
      left += widthOf(group) * scale + gap;
    }
    floor += LABEL + (narrow ? 28 : 18);
  }
  set(picture, { width, height: floor });
  const big = BIG.reduce((sum, group) => sum + widthOf(group) * scale, gap * (BIG.length - 1));
  stage.style.setProperty("--big", narrow ? "1fr" : `${big}px`);
}

/** Every hue in turn, never two of the same side by side. */
function anyCommand(index: number): Command {
  return COMMANDS[(index * 3 + Math.floor(index / 5)) % COMMANDS.length] ?? "build";
}
