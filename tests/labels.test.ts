import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { blockAlone, COMMANDS, cubeLabel, drawCube } from "../site/draw/cube.ts";
import { LABELS } from "../site/draw/label.ts";
import { draw } from "../site/draw/svg.ts";
import { drawGlass, levelOf } from "../site/scene/glass.ts";
import { drawBlock, drawStep, type Step } from "../site/sections/hood.ts";
import { rulesOf } from "./support.ts";

// The texts of a drawing that stand on the line they are written at: page.css drops their baseline by a third of
// their letters, the one home of that fact, so code gives them the line and no offset of its own.

const PAGE = rulesOf(readFileSync(join(import.meta.dir, "..", "site", "page.css"), "utf8"));
const DROP = "transform: translateY(var(--label-drop))";
const SIZE = /^font-size:\s*var\(--size-[a-z-]+\)$/;
const CENTRED = [...Object.values(LABELS), ...COMMANDS.map(cubeLabel)];

/** What the drawing functions need of the page: elements that keep their attributes and their words. */
class Node {
  readonly attributes = new Map<string, string>();
  readonly children: Node[] = [];
  textContent = "";
  constructor(readonly tag: string) {}
  getAttribute = (name: string) => this.attributes.get(name) ?? null;
  setAttribute = (name: string, value: string) => void this.attributes.set(name, value);
  append = (child: Node) => void this.children.push(child);
}
const drawn: Node[] = [];
const browser = { document: globalThis.document };
beforeAll(() => {
  Object.assign(globalThis, {
    document: {
      createElementNS: (_namespace: string, tag: string) => {
        const node = new Node(tag);
        drawn.push(node);
        return node;
      },
    },
  });
});
afterAll(() => Object.assign(globalThis, browser));

/** The rules of page.css whose selector names the class. */
const rulesOfClass = (voice: string) =>
  PAGE.filter(({ selector }) => selector.split(",").some((one) => one.trim() === `.${voice}`));
/** The line (y) of each text drawn with the class: null when it has none. */
const linesOf = (voice: string) =>
  drawn
    .filter((node) => node.tag === "text" && node.getAttribute("class") === voice)
    .map((node) => node.getAttribute("y"));

describe("the labels of a drawing", () => {
  test("every class of them has a size and the drop of --label-drop in page.css", () => {
    expect(CENTRED.length).toBeGreaterThan(Object.keys(LABELS).length);
    for (const voice of CENTRED) {
      const declarations = rulesOfClass(voice).flatMap((rule) => rule.declarations);
      expect([voice, declarations.includes(DROP)]).toEqual([voice, true]);
      expect([voice, declarations.some((one) => SIZE.test(one))]).toEqual([voice, true]);
    }
  });

  test("the drop of page.css is for those classes only", () => {
    const dropped = PAGE.filter(({ declarations }) => declarations.includes(DROP)).flatMap(
      ({ selector }) => selector.split(",").map((one) => one.trim().replace(/^\./, "")),
    );
    expect(dropped.sort()).toEqual([...CENTRED].sort());
  });

  test("no label is drawn at an offset of its line", () => {
    const svg = draw("svg");
    // A step's words are on the line of its number, and its number is written at the origin of its own group.
    const step: Step = { path: "M0 0H10", at: [288, 118], carries: "command" };
    drawStep(svg, step, 0, "Asks");
    expect(linesOf(LABELS.step)).toEqual(["118"]);
    expect(linesOf(LABELS.stepNumber)).toEqual([null]);
    // A block's words are on the line of its middle.
    drawBlock(svg, 480, 96, 264, 116, "hook", LABELS.hook);
    expect(linesOf(LABELS.hook)).toEqual(["154"]);
    drawBlock(svg, 480, 310, 264, 198, "run", LABELS.run);
    expect(linesOf(LABELS.run)).toEqual(["409"]);
    // A cube's label is at the middle of the cube, which is the origin of its own group.
    for (const command of COMMANDS) {
      drawCube(command, { x: 0, y: 0, side: 100 }, svg);
      expect(linesOf(cubeLabel(command))).toEqual([null]);
    }
    // The badge of the install is at the middle of its block.
    blockAlone("orange", "4", 52);
    expect(linesOf(LABELS.badge)).toEqual([null]);
    // The numbers of a glass are on the line of their graduation, and its reading on the level it reads.
    const glass = drawGlass(svg, 1);
    glass.pour(levelOf(10), 0);
    const graduations = [String(levelOf(4)), String(levelOf(8))];
    expect(linesOf(LABELS.glassNumber).sort()).toEqual(graduations.sort());
    expect(linesOf(LABELS.glassReading)).toEqual([String(levelOf(10))]);
  });
});
