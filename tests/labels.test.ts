import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { COMMANDS, drawCube } from "../site/draw/cube.ts";
import { LABELS } from "../site/draw/label.ts";
import { drawMeniskBlock, drawStep, type Step } from "../site/draw/plan.ts";
import { blockAlone, SIDE } from "../site/kit/block.ts";
import { rulesOf, selectorsOf } from "../site/kit/css.ts";
import { FACE, LABEL_ATTRIBUTES, LABEL_CLASS, LETTERS } from "../site/kit/label.ts";
import { draw } from "../site/kit/svg.ts";
import { drawGlass, levelOf } from "../site/scene/glass.ts";

// The texts of a drawing that stand on the line they are written at: base.css drops their baseline by a third of
// their letters, the one home of that fact, so code gives them the line and no offset of its own.

const cssOf = (...names: string[]) =>
  names.map((name) => readFileSync(join(import.meta.dir, "..", "site", name), "utf8")).join("\n");
const RULES = rulesOf(cssOf("kit/base.css", "page.css"));
const TOKENS = cssOf("kit/scale.css", "theme.css");
const DROP = "transform: translateY(var(--label-drop))";
const SIZE = /^font-size:\s*(?:var\(--size-[a-z-]+\)|min\(.*\))$/;
/** The one rule that sizes a cube's label, as base.css writes it. */
const FIT = `min(var(--size-cube-label-max), calc(var(${FACE}) * var(--user-unit) * var(--label-fill) / (var(${LETTERS}) * var(--letter-advance))))`;
const CENTRED = Object.values(LABELS);
/** What drawLabel writes on a text: the attributes of its closed type, its class, and the custom properties. */
const WRITTEN = [...LABEL_ATTRIBUTES, "class", "style"];
/** The only thing a label's style says: the facts its fit is computed from. */
const FACTS = new RegExp(`^(?:(?:${LETTERS}|${FACE}): \\d+)(?:; (?:${LETTERS}|${FACE}): \\d+)*$`);
/**
 * The width in em of each command in Gabarito bold, measured in a browser with canvas measureText at "700 100px
 * Gabarito" (width over 100), the one home of these numbers.
 * --letter-advance is the widest advance per letter of them (tsc, 1.3563 over 3).
 */
const EM_OF = { build: 2.2128, tsc: 1.3563, jest: 1.6384, vitest: 2.5426, eslint: 2.4529 };
/** The decimals of --letter-advance that the measurements fix. */
const ADVANCE_DIGITS = 3;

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
beforeEach(() => {
  drawn.length = 0;
});
afterAll(() => Object.assign(globalThis, browser));

/** The rules of the stylesheets whose selector names the class. */
const rulesOfClass = (voice: string) =>
  RULES.filter(({ selector }) => selectorsOf(selector).includes(`.${voice}`));
const textsOf = (voice: string) =>
  drawn.filter(
    (node) => node.tag === "text" && node.getAttribute("class") === `${LABEL_CLASS} ${voice}`,
  );
/** The line (y) of each text drawn with the class: null when it has none. */
const linesOf = (voice: string) => textsOf(voice).map((node) => node.getAttribute("y"));

describe("the labels of a drawing", () => {
  test("every voice of them has a size", () => {
    for (const voice of CENTRED) {
      const declarations = rulesOfClass(voice).flatMap((rule) => rule.declarations);
      expect([voice, declarations.some((one) => SIZE.test(one))]).toEqual([voice, true]);
    }
  });

  test("the drop of --label-drop is one rule, of the class every label has", () => {
    const dropped = RULES.filter(({ declarations }) => declarations.includes(DROP));
    expect(dropped.map(({ selector }) => selector)).toEqual([`.${LABEL_CLASS}`]);
  });

  test("a cube's label size is one rule, from the facts the code writes", () => {
    const [rule] = rulesOfClass(LABELS.cube).filter(({ declarations }) =>
      declarations.some((one) => SIZE.test(one)),
    );
    expect(rule?.declarations).toContain(`font-size: ${FIT}`);
    for (const token of [
      "--size-cube-label-max",
      "--label-fill",
      "--letter-advance",
      "--user-unit",
    ])
      expect([token, TOKENS.includes(`${token}:`)]).toEqual([token, true]);
  });

  test("each command's label fits its face, at the size the rule gives it", () => {
    const token = (name: string) =>
      Number.parseFloat(TOKENS.match(new RegExp(`${name}:\\s*([\\d.]+)`))?.[1] ?? "");
    const [cap, fill, advance] = [
      token("--size-cube-label-max"),
      token("--label-fill"),
      token("--letter-advance"),
    ];
    expect([cap, fill, advance].every(Number.isFinite)).toBe(true);
    expect(fill).toBeLessThan(1);
    const widest = Math.max(...COMMANDS.map((command) => EM_OF[command] / command.length));
    expect(advance).toBeCloseTo(widest, ADVANCE_DIGITS);
    for (const command of COMMANDS) {
      const size = Math.min(cap, (SIDE * fill) / (command.length * advance));
      expect([command, size * EM_OF[command] <= SIDE * fill]).toEqual([command, true]);
    }
  });

  test("a label carries no position but x, y and its anchor", () => {
    const svg = draw("svg");
    drawStep(
      svg,
      {
        way: [
          [0, 0],
          [10, 0],
        ],
        at: [1, 2],
        carries: "fact",
      },
      0,
      "Asks",
    );
    drawMeniskBlock(svg, 0, 0, 10, 10, "hook", LABELS.hook);
    blockAlone("orange", "4", 52);
    drawCube("tsc", { x: 0, y: 0, side: 100 }, svg);
    drawGlass(svg, 1).pour(levelOf(10), 0);
    const attributes = CENTRED.flatMap((voice) =>
      textsOf(voice).flatMap((node) => [...node.attributes.keys()]),
    );
    expect(attributes.length).toBeGreaterThan(0);
    expect(attributes.filter((name) => !WRITTEN.includes(name))).toEqual([]);
    const styles = CENTRED.flatMap((voice) =>
      textsOf(voice).map((node) => node.getAttribute("style")),
    );
    expect(styles.filter((one) => one !== null && !FACTS.test(one))).toEqual([]);
  });

  test("no label is drawn at an offset of its line", () => {
    const svg = draw("svg");
    // A step's words are on the line of its number, and its number is written at the origin of its own group.
    const step: Step = {
      way: [
        [0, 0],
        [10, 0],
      ],
      at: [288, 118],
      carries: "command",
    };
    drawStep(svg, step, 0, "Asks");
    expect(linesOf(LABELS.step)).toEqual(["118"]);
    expect(linesOf(LABELS.stepNumber)).toEqual([null]);
    // A block's words are on the line of its middle.
    drawMeniskBlock(svg, 480, 96, 264, 116, "hook", LABELS.hook);
    expect(linesOf(LABELS.hook)).toEqual(["154"]);
    drawMeniskBlock(svg, 480, 310, 264, 198, "run", LABELS.run);
    expect(linesOf(LABELS.run)).toEqual(["409"]);
    // A cube's label is at the middle of the cube, which is the origin of its own group, and says its word's length.
    for (const command of COMMANDS) drawCube(command, { x: 0, y: 0, side: 100 }, svg);
    expect(linesOf(LABELS.cube)).toEqual(COMMANDS.map(() => null));
    expect(textsOf(LABELS.cube).map((node) => node.getAttribute("style"))).toEqual(
      COMMANDS.map((command) => `${LETTERS}: ${command.length}; ${FACE}: ${SIDE}`),
    );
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
