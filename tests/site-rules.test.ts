import { describe, expect, test } from "bun:test";
import { lintInCopy, messageOf } from "./support.ts";

// Three rules of the site are read by Biome, which parses the code: site code names no measure (the distances and the
// angles are CSS's, and a value that is a token of theme.css is written as the token), it sets no font size (the size of
// a letter is a class of page.css and a token of theme.css), and no animation starts but through site/arrival.ts. The overrides of biome.json reach files by their path, so the fixtures are linted in a copy of
// the configuration (tests/support.ts). A fixture counts as flagged only by the message of the rule it tests.

const FLAGGED = "flagged";
const FINE = "fine";
type Fixtures = Record<string, [string, string]>;

/**
 * Every CSS length, angle and percentage unit, written apart from the rule: a rule that loses one of them is caught by
 * its fixture, as a list that both made the rule and the fixtures would lose the fixture with it.
 */
const UNITS = [
  ...["px", "em", "rem", "vh", "vw", "vmin", "vmax", "dvh", "dvw", "svh", "svw", "lvh", "lvw"],
  ...["ch", "ex", "cap", "ic", "lh", "rlh", "cqw", "cqh", "cqi", "cqb", "cqmin", "cqmax"],
  ...["pt", "pc", "in", "cm", "mm", "q", "deg", "grad", "rad", "turn", "%"],
];

const measureFixtures = (): Fixtures => ({
  ...Object.fromEntries(
    UNITS.flatMap((unit, index) => [
      [`site/in-${index}.ts`, [FLAGGED, `export const a = "3${unit}";`]],
      [`site/in-capitals-${index}.ts`, [FLAGGED, `export const a = "3${unit.toUpperCase()}";`]],
    ]),
  ),
  "site/pixels.ts": [FLAGGED, 'export const a = "0 12px";'],
  "site/pixels-negative.ts": [FLAGGED, 'export const a = "-3px";'],
  "site/decimal.ts": [FLAGGED, 'export const a = "1.5em";'],
  "site/pixels-in-a-list.ts": [FLAGGED, 'export const a = ["0", "translate(0 8px)"];'],
  "site/template.ts": [FLAGGED, `export const a = (x: number) => \`\${x}px 12px\`;`],
  "site/template-on-two-lines.ts": [FLAGGED, "export const a = `top\n  3rem`;"],
  "site/build/head.ts": [FLAGGED, 'export const a = "1200px";'],
  "site/text/words.ts": [FLAGGED, 'export const a = "50% of 12px";'],
  "site/important.ts": [FLAGGED, 'export const a = "12px!important";'],
  "site/zero.ts": [FINE, 'export const a = "0px";'],
  "site/token.ts": [FINE, 'export const a = "var(--space-3)";'],
  "site/number.ts": [FINE, "export const a = 12;"],
  "site/word.ts": [FINE, 'export const a = "m3px";'],
  "site/path-data.ts": [FINE, 'export const a = "M-38-12V-20Q-38-38-20-38H-8";'],
  "site/comment.ts": [FINE, "// 12px, 90deg and 100%\nexport const a = 1;"],
  "site/text/docs/legal.ts": [FINE, 'export const a = "50% of 12px";'],
});

const ANIMATE_FIXTURES: Fixtures = {
  "site/start.ts": [FLAGGED, "export const a = (e: Element) => e.animate([], 1);"],
  "site/start-optionally.ts": [FLAGGED, "export const a = (e?: Element) => e?.animate([], 1);"],
  "site/start-by-brackets.ts": [FLAGGED, 'export const a = (e: Element) => e["animate"]([], 1);'],
  "site/new-animation.ts": [FLAGGED, "export const a = (e: KeyframeEffect) => new Animation(e);"],
  "site/new-effect.ts": [FLAGGED, "export const a = () => new KeyframeEffect(null, []);"],
  "site/arrival.ts": [
    FINE,
    "export const a = (e: Element) => e.animate([], 1);\nexport const b = () => new Animation();",
  ],
  "site/method.ts": [FINE, "export interface Roll { animate(a: number[], b: number): void }"],
  "site/property.ts": [FINE, "export interface Roll { animate: (a: number[]) => void }"],
  "site/helper.ts": [FINE, "declare const animate: (e: Element) => void;\nanimate(document.body);"],
  "site/comment-of-a-call.ts": [FINE, "// animate(a, b) and x.animate(c)\nexport const a = 1;"],
};

const FONT_SIZE_FIXTURES: Fixtures = {
  "site/attribute.ts": [FLAGGED, 'export const a = { "font-size": 13, fill: "red" };'],
  "site/attribute-capitals.ts": [FLAGGED, 'export const a = { "FONT-SIZE": 13 };'],
  "site/key.ts": [FLAGGED, "export const a = { fontSize: 13 };"],
  "site/key-font.ts": [FLAGGED, 'export const a = { font: "13px serif" };'],
  "site/key-font-quoted.ts": [FLAGGED, 'export const a = { "font": "serif" };'],
  "site/computed-key.ts": [FLAGGED, 'export const a = { ["font-size"]: 13 };'],
  "site/set.ts": [FLAGGED, 'export const a = (e: Element) => e.setAttribute("font-size", "13");'],
  "site/set-font.ts": [
    FLAGGED,
    'export const a = (e: Element) => e.setAttribute("font", "serif");',
  ],
  "site/set-property.ts": [
    FLAGGED,
    'export const a = (e: HTMLElement) => e.style.setProperty("font-size", "13");',
  ],
  "site/set-property-font.ts": [
    FLAGGED,
    'export const a = (e: HTMLElement) => e.style.setProperty("font", "serif");',
  ],
  "site/style.ts": [FLAGGED, "export const a = (e: HTMLElement) => { e.style.fontSize = x; };"],
  "site/style-font.ts": [FLAGGED, "export const a = (e: HTMLElement) => { e.style.font = x; };"],
  "site/style-text.ts": [FLAGGED, 'export const a = "fill: red; font-size: var(--x)";'],
  "site/style-text-font.ts": [FLAGGED, 'export const a = "fill: red;font: serif";'],
  "site/style-text-first.ts": [FLAGGED, 'export const a = "font-size:1";'],
  "site/template.ts": [FLAGGED, `export const a = (x: string) => \`font-size: \${x}\`;`],
  "site/text/words.ts": [FLAGGED, 'export const a = { "font-size": 1 };'],
  "site/set-ns.ts": [
    FLAGGED,
    'export const a = (e: Element) => e.setAttributeNS(null, "font-size", "13");',
  ],
  "site/set-optional.ts": [
    FLAGGED,
    'export const a = (e?: Element) => e?.setAttribute("font-size", "13");',
  ],
  "site/set-important.ts": [
    FLAGGED,
    'export const a = (e: HTMLElement) => e.style.setProperty("font-size", "13px", "important");',
  ],
  "site/style-brackets.ts": [
    FLAGGED,
    'export const a = (e: HTMLElement) => { e.style["font"] = x; };',
  ],
  "site/style-brackets-size.ts": [
    FLAGGED,
    'export const a = (e: HTMLElement) => { e.style["font-size"] = x; };',
  ],
  "site/destructuring-rename.ts": [
    FINE,
    "export const a = (w: Element) => { const { fontSize: size } = getComputedStyle(w); return size; };",
  ],
  "site/interface.ts": [FINE, "export interface Look { font: string }"],
  "site/type.ts": [FINE, "export type Look = { fontSize?: string; font: string };"],
  "site/class-field.ts": [FINE, 'export class Label { font = "x"; fontSize = 3; }'],
  "site/set-other.ts": [
    FINE,
    'export const a = (e: Element) => e.setAttribute("class", "font-size");',
  ],
  "site/set-ns-other.ts": [
    FINE,
    'export const a = (e: Element) => e.setAttributeNS(null, "fill", "red");',
  ],
  "site/style-brackets-read.ts": [FINE, 'export const a = (e: HTMLElement) => e.style["font"];'],
  "site/class.ts": [FINE, 'export const a = { class: "glass-number" };'],
  "site/read.ts": [
    FINE,
    "export const a = (w: Element) => { const { fontSize } = getComputedStyle(w); return fontSize; };",
  ],
  "site/read-by-a-name.ts": [
    FINE,
    "export const a = (w: Element) => getComputedStyle(w).fontSize;",
  ],
  "site/read-property.ts": [
    FINE,
    'export const a = (w: Element) => getComputedStyle(w).getPropertyValue("font-size");',
  ],
  "site/read-font-property.ts": [
    FINE,
    'export const a = (w: Element) => getComputedStyle(w).getPropertyValue("font");',
  ],
  "site/read-attribute.ts": [FINE, 'export const a = (w: Element) => w.getAttribute("font-size");'],
  "site/word.ts": [FINE, 'export const a = "the font is chosen by the css";'],
  "site/other-name.ts": [FINE, 'export const a = { fontFamily: "x", "background-font": 1 };'],
  "site/comment.ts": [FINE, "// font-size and fontSize and font: x\nexport const a = 1;"],
  "site/text/docs/legal.ts": [FINE, 'export const a = { "font-size": 1 };'],
};

/** The fixtures that the plugin flags, by its own message. */
function flaggedBy(plugin: string, fixtures: Fixtures): string[] {
  const message = messageOf(plugin);
  const sources = Object.fromEntries(
    Object.entries(fixtures).map(([name, [, source]]) => [name, source]),
  );
  return [
    ...new Set(
      lintInCopy(sources)
        .filter((diagnostic) => diagnostic.message === message)
        .map(({ file }) => file),
    ),
  ].sort();
}

const namedAs = (fixtures: Fixtures, kind: string) =>
  Object.entries(fixtures)
    .filter(([, [is]]) => is === kind)
    .map(([name]) => name)
    .sort();

describe("the rules of the site, read by Biome", () => {
  test("site code names no measure, but in the prose of the docs", () => {
    const fixtures = measureFixtures();
    expect(flaggedBy("no-measure-literal.grit", fixtures)).toEqual(namedAs(fixtures, FLAGGED));
  });

  test("site code sets no font size, but reads it", () => {
    expect(flaggedBy("no-font-size.grit", FONT_SIZE_FIXTURES)).toEqual(
      namedAs(FONT_SIZE_FIXTURES, FLAGGED),
    );
  });

  test("a fixture flagged by another rule does not count for the rule under test", () => {
    const fixtures: Fixtures = { "site/measure.ts": [FINE, 'export const a = "12px";'] };
    expect(flaggedBy("no-measure-literal.grit", fixtures)).toEqual(["site/measure.ts"]);
    expect(flaggedBy("no-font-size.grit", fixtures)).toEqual([]);
    expect(flaggedBy("no-animate-call.grit", fixtures)).toEqual([]);
  });

  test("an animation starts through site/arrival.ts only", () => {
    expect(flaggedBy("no-animate-call.grit", ANIMATE_FIXTURES)).toEqual(
      namedAs(ANIMATE_FIXTURES, FLAGGED),
    );
  });
});
