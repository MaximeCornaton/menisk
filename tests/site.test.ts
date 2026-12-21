import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { addressOfPage, allPages, IMAGE } from "../site/build/head.ts";
import { leaving } from "../site/dom.ts";
import {
  BIG,
  COMMANDS_MEASURED,
  cubesIn,
  MEASURED,
  MEMORY_MEASURED,
  memoryIn,
  SMALL,
  shareOf,
} from "../site/measured.ts";
import { menu } from "../site/menu.ts";
import { DISTANCES, EASES, PLACE, REEL, TIMES } from "../site/motion.ts";
import { DOCS, FOLDERS, homeFrom, PAGES, pageAt, pageOf } from "../site/pages.ts";
import { INSTALL_SCRIPT, SITE, SOURCE } from "../site/repository.ts";
import { simulate } from "../site/simulation.ts";
import { docIn } from "../site/text/docs/index.ts";
import { en } from "../site/text/en.ts";
import { footerNote, memoryTitle, sidesOf } from "../site/text/measures.ts";
import { capitalised, IN_WORDS_UP_TO } from "../site/text/numbers.ts";
import {
  addressIn,
  FRACTION_TOLERANCE,
  FRACTIONS,
  type Language,
  SPOKEN,
  wordsIn,
} from "../site/text/words.ts";

const ROOT = join(import.meta.dir, "..");
const files = readdirSync(join(ROOT, "site"), { recursive: true, encoding: "utf8" })
  .filter((name) => /\.(ts|css|html)$/.test(name) && !name.startsWith("dist"))
  .map((name) => ({ name, source: readFileSync(join(ROOT, "site", name), "utf8") }));

/** The code of the site: its TypeScript, and the tests written for it. */
const scripts = [
  ...files.filter(({ name }) => name.endsWith(".ts")),
  ...["site.test.ts", "arrival.test.ts"].map((name) => ({
    name: `tests/${name}`,
    source: readFileSync(join(ROOT, "tests", name), "utf8"),
  })),
];

const sourceOf = (name: string) => files.find((file) => file.name === name)?.source ?? "";
/** The files that draw frames: the drawings, the scene, the reel, and any that runs a frame loop. */
const drawing = files.filter(
  ({ name, source }) =>
    name.endsWith(".ts") &&
    (/^(?:draw|scene)\//.test(name) ||
      name === "reel.ts" ||
      /whileSeen\(|frameLoop\(/.test(source)),
);

/** The arguments of a call that opens at `start`, as written, split at their top-level commas. */
function argumentsAt(source: string, start: number): string[] {
  const found: string[] = [];
  let depth = 0;
  let from = start;
  let quote = "";
  for (let at = start; at < source.length; at++) {
    const char = source.charAt(at);
    if (quote) {
      if (char === "\\") at++;
      else if (char === quote) quote = "";
    } else if (char === '"' || char === "'" || char === "`") quote = char;
    else if ("([{".includes(char)) depth++;
    else if (")]}".includes(char) && depth > 0) depth--;
    else if (char === ")" || (char === "," && depth === 0)) {
      found.push(source.slice(from, at).trim());
      if (char === ")") return found;
      from = at + 1;
    }
  }
  return found;
}

/** What a constant of a source is set to, up to the end of its statement; undefined when the name is no constant. */
function constantIn(source: string, name: string): string | undefined {
  const declared = new RegExp(`\\bconst ${name}\\b[^=]*=`).exec(source);
  if (!declared) return undefined;
  const start = declared.index + declared[0].length;
  return argumentsAt(`${source.slice(start).split(/;\s*\n/)[0]})`, 0)[0];
}

/**
 * The keyframes of a source: every `Keyframe[]` constant, and what every call of `animate` is given as keyframes (the
 * first argument of an element's own, the second of the helper of site/arrival.ts), written in the call or in a
 * constant of the file. What is neither (a parameter) is listed apart.
 */
function keyframesIn(source: string): { written: string[]; passed: string[] } {
  const named = [...source.matchAll(/: Keyframe\[\] = \[[\s\S]*?\n\];/g)].map(([block]) => block);
  const given = [...source.matchAll(/(?<!function )(\.)?\banimate\(/g)].flatMap((call) => {
    const keyframes = argumentsAt(source, call.index + call[0].length)[call[1] ? 0 : 1];
    return keyframes === undefined ? [] : [keyframes];
  });
  const passed = given.filter(
    (keyframes) => !keyframes.startsWith("[") && !constantIn(source, keyframes),
  );
  const written = given.flatMap((keyframes) =>
    keyframes.startsWith("[") ? [keyframes] : (constantIn(source, keyframes) ?? []),
  );
  return { written: [...named, ...written], passed };
}
/** Where a `/` divides: right after a value (a name, a number, a closing bracket or quote, `++` or `--`). */
const AFTER_A_VALUE = /(?:[\w$)\]'"`]|\+\+|--)$/;
/** The words a value follows: a `/` after one of them opens a regular expression, as after any operator. */
const BEFORE_A_VALUE =
  /(?<![\w$.])(?:await|case|delete|do|else|in|instanceof|new|of|return|throw|typeof|void|yield)$/;
/** Whether a `/` after this code opens a regular expression rather than divides. */
const opensAPattern = (code: string) => {
  const before = code.trimEnd();
  return !AFTER_A_VALUE.test(before) || BEFORE_A_VALUE.test(before);
};

/** Where `as` renames and asserts nothing: the lists of an import or an export, and the keys of a mapped type. */
const RENAMES = /^(?:import|export)\s+(?:type\s+)?\{[^}]*\}|\[\s*[\w$]+\s+in\s+[^\]]+\]/gm;

/** What ends a block comment. */
const CLOSES_A_COMMENT = "*/";

/**
 * A source as code alone: its comments dropped, its strings and patterns emptied, its templates kept to their
 * substitutions, which are code.
 */
function codeOf(source: string): string {
  let code = "";
  let at = 0;
  // Moves past a quoted run that ends at `close`, a backslash keeping the next character in.
  function skipQuoted(close: string) {
    while (at < source.length && source.charAt(at) !== close)
      at += source.charAt(at) === "\\" ? 2 : 1;
    at++;
  }
  // Moves past a pattern: a `/` inside a class of characters does not close it.
  function skipPattern() {
    let inClass = false;
    while (at < source.length) {
      const char = source.charAt(at);
      at += char === "\\" ? 2 : 1;
      if (char === "[") inClass = true;
      else if (char === "]") inClass = false;
      else if (char === "/" && !inClass) return;
    }
  }
  // Moves to `marker`, or to the end of the source when it never comes.
  function skipTo(marker: string) {
    const end = source.indexOf(marker, at);
    at = end < 0 ? source.length : end;
  }
  function readTemplate() {
    code += "`";
    while (at < source.length) {
      const char = source.charAt(at);
      if (char === "\\") at += 2;
      else if (char === "`") {
        at++;
        code += "`";
        return;
      } else if (char === "$" && source.charAt(at + 1) === "{") {
        at += 2;
        code += "${";
        readCode(true);
      } else at++;
    }
  }
  // Reads code up to the end, or up to the `}` that closes the substitution it is in.
  function readCode(inSubstitution: boolean) {
    let depth = 0;
    while (at < source.length) {
      const char = source.charAt(at);
      const next = source.charAt(at + 1);
      if (char === "/" && next === "/") skipTo("\n");
      else if (char === "/" && next === "*") {
        skipTo(CLOSES_A_COMMENT);
        at += CLOSES_A_COMMENT.length;
      } else if (char === '"' || char === "'") {
        at++;
        skipQuoted(char);
        code += `${char}${char}`;
      } else if (char === "`") {
        at++;
        readTemplate();
      } else if (char === "/" && opensAPattern(code)) {
        at++;
        skipPattern();
        code += "/./";
      } else {
        at++;
        code += char;
        if (char === "{") depth++;
        else if (char === "}" && depth-- === 0 && inSubstitution) return;
      }
    }
  }
  readCode(false);
  return code;
}
/** A distance or an angle that is not nothing. */
const MEASURE = /(?<![\w.-])(?:\d*\.\d+|[1-9]\d*)(?:px|r?em|deg|turn|rad|v[hw]|%)/g;
/** What makes the page tell where things stand, or what style they have. */
const READS_THE_PAGE =
  /\b(?:(?:client|offset|scroll)(?:Width|Height|Top|Left)|getComputedStyle|getBoundingClientRect|getAnimations)\b/g;

/** A source with the arguments of every call that starts with `opening` taken out, its parentheses balanced. */
function withoutCallbacksOf(source: string, opening: string): string {
  let kept = "";
  let from = 0;
  for (let at = source.indexOf(opening); at >= 0; at = source.indexOf(opening, from)) {
    kept += source.slice(from, at);
    let depth = 0;
    let end = at + opening.length - 1;
    do {
      const char = source[end];
      if (char === "(") depth++;
      else if (char === ")") depth--;
      end++;
    } while (depth > 0 && end < source.length);
    from = end;
  }
  return kept + source.slice(from);
}

/** The rules of a stylesheet, each with the at-rules it stands in (comments left out). */
function rulesOf(css: string): { within: string[]; selector: string; declarations: string[] }[] {
  const rules: { within: string[]; selector: string; declarations: string[] }[] = [];
  const open: string[] = [];
  let text = "";
  for (const char of css.replace(/\/\*[\s\S]*?\*\//g, "")) {
    if (char === "{") {
      open.push(text.trim());
      text = "";
    } else if (char === "}") {
      const selector = open.pop() ?? "";
      const declarations = text
        .split(";")
        .map((one) => one.trim())
        .filter(Boolean);
      if (declarations.length) rules.push({ within: [...open], selector, declarations });
      text = "";
    } else text += char;
  }
  return rules;
}

/** What an at-rule asks of the reader's wish for movement, however it is written: `(prefers-reduced-motion)` alone
    asks for less, as `: reduce` does. */
function wishOf(atRule: string): "reduce" | "no-preference" | undefined {
  const asked = atRule
    .replace(/\s+/g, "")
    .match(/\(prefers-reduced-motion(?::(reduce|no-preference))?\)/);
  if (!asked) return undefined;
  return asked[1] === "no-preference" ? "no-preference" : "reduce";
}
const forLess = (within: string[]) => within.some((rule) => wishOf(rule) === "reduce");
const forMovement = (within: string[]) => within.some((rule) => wishOf(rule) === "no-preference");
/** The tokens of theme.css that its reduce rule sets to 0s: what moves with them stops by itself. */
const zeroed = rulesOf(sourceOf("theme.css"))
  .filter(({ within }) => forLess(within))
  .flatMap(({ declarations }) => declarations)
  .filter((one) => /^--[\w-]+:\s*0s$/.test(one))
  .map((one) => one.split(":")[0] ?? "");
const MOTION = /^(?:animation|transition)(?:-[a-z-]+)?\s*:\s*(.*)$/s;
const LITERAL_TIME = /(?<![\w-])\d*\.?\d+m?s\b/;
/** The changes of page have their one rule of calm (page.css); every other motion of CSS is a transition of the
    interface, on a token that calm zeroes. */
const OF_A_CHANGE_OF_PAGE = "::view-transition-";

describe("site", () => {
  test.each(files.filter(({ name }) => name !== "theme.css"))(
    "$name takes its colours from the theme",
    ({ source }) => {
      expect(source.match(/#[0-9a-f]{3,8}\b(?!-)|\b(rgb|hsl|oklch)a?\(/gi) ?? []).toEqual([]);
    },
  );

  // The page shows what the program does because it runs its rules; it depends on nothing else.
  // The build runs on Bun beside the page, it is not part of it.
  test.each(files.filter(({ name }) => name !== "build.ts" && !name.startsWith("build/")))(
    "$name imports only the site and the domain",
    ({ name, source }) => {
      for (const [, target = ""] of source.matchAll(/\bfrom "([^"]+)"/g)) {
        const path = normalize(join("site", dirname(name), target));
        expect(target.startsWith(".") && /^(site|src\/domain)\//.test(path)).toBe(true);
      }
    },
  );

  // Whether the reader asked for less movement has one reader, site/motion.ts, which follows its changes: a second one
  // could disagree, and a list read while it is listened to can lose a change in Chrome.
  test("only site/motion.ts asks whether the reader wants less movement", () => {
    const readers = files.filter(
      ({ name, source }) => name.endsWith(".ts") && /prefers-reduced-motion/.test(source),
    );
    expect(readers.map(({ name }) => name)).toEqual(["motion.ts"]);
  });

  // Code starts motion only as an arrival (site/arrival.ts), which stops it for who asks for less. This is a tripwire
  // against a mistake, not a wall against intent: a call written another way would pass it.
  test("only site/arrival.ts starts an animation", () => {
    const starting = files.filter(
      ({ name, source }) => name.endsWith(".ts") && source.includes(".animate("),
    );
    expect(starting.map(({ name }) => name)).toEqual(["arrival.ts"]);
  });

  // "Less motion" has one decider per motion. In CSS a reduce rule is only one of its two homes there: the tokens of
  // the interface (theme.css) and the changes of page.
  test("in CSS, a reduce rule is one of the homes of less motion", () => {
    const strays = files
      .filter(({ name }) => name.endsWith(".css"))
      .flatMap(({ name, source }) =>
        rulesOf(source)
          .filter(({ within }) => forLess(within))
          .filter(({ selector }) =>
            name === "theme.css" ? selector !== ":root" : !selector.includes(OF_A_CHANGE_OF_PAGE),
          )
          .map(({ selector }) => `${name}: ${selector}`),
      );
    expect(strays).toEqual([]);
    expect(zeroed).toEqual(["--quick", "--line-draws", "--settle"]);
  });

  // An arrival is decided by code alone: zeroing its rhythm in CSS would make a second decider.
  // The motions of a change of page are written for who accepts movement (the test above); for the others, this rule
  // stops even the browser's own cross-fade.
  test("the calm of the changes of page stops every part of them", () => {
    const calm = rulesOf(sourceOf("page.css")).filter(
      ({ within, selector }) => forLess(within) && selector.includes(OF_A_CHANGE_OF_PAGE),
    );
    const parts = calm.flatMap(({ selector }) => selector.split(",").map((one) => one.trim()));
    expect(parts.sort()).toEqual(
      ["group", "new", "old"].map((part) => `${OF_A_CHANGE_OF_PAGE}${part}(*)`),
    );
    expect(calm.flatMap(({ declarations }) => declarations)).toEqual(["animation: none"]);
  });

  test("no time or easing that code moves with is zeroed in CSS", () => {
    for (const token of [...TIMES, ...EASES]) expect(zeroed).not.toContain(token);
  });

  test("every animation and transition of page.css stops for who asks for less movement", () => {
    const moving = rulesOf(sourceOf("page.css"))
      .filter(({ within }) => !within.some((rule) => rule.startsWith("@keyframes")))
      .flatMap(({ within, selector, declarations }) =>
        declarations.flatMap((declaration) => {
          const value = declaration.match(MOTION)?.[1];
          if (value === undefined || value === "none") return [];
          const tokens = [...value.matchAll(/var\((--[\w-]+)\)/g)].map(([, token]) => token ?? "");
          const stops =
            forMovement(within) ||
            (tokens.length > 0 &&
              tokens.every((token) => zeroed.includes(token)) &&
              !LITERAL_TIME.test(value));
          return stops ? [] : [`${selector} { ${declaration} }`];
        }),
      );
    expect(moving).toEqual([]);
  });

  // The names code moves and CSS defines are checked on both sides: a rename on one side fails here.
  test("what code moves with is defined by CSS, at rest where code expects it", () => {
    const css = sourceOf("page.css");
    expect(css.match(new RegExp(`@property ${REEL} \\{[^}]*initial-value: ([^;]+);`))?.[1]).toBe(
      "0",
    );
    expect(css).toContain(`translate: 0 calc((var(${PLACE}) - var(${REEL})) * 100%);`);
    const theme = sourceOf("theme.css");
    const keyframed = files
      .filter(({ name }) => name.endsWith(".ts"))
      .flatMap(({ source }) => keyframesIn(source).written)
      .flatMap((block) =>
        [...block.matchAll(/var\((--[\w-]+)\)/g)].map(([, token]) => token ?? ""),
      );
    expect(keyframed.length).toBeGreaterThan(0);
    for (const token of [...TIMES, ...EASES, ...DISTANCES, ...keyframed])
      expect([token, new RegExp(`(?<![\\w-])${token}:`).test(theme)]).toEqual([token, true]);
  });

  test("the wish for movement is read however a rule writes it", () => {
    expect(
      [
        "@media (prefers-reduced-motion: reduce)",
        "@media (prefers-reduced-motion:reduce)",
        "@media (prefers-reduced-motion)",
        "@media screen and (prefers-reduced-motion: reduce)",
        "@media (prefers-reduced-motion: no-preference)",
        "@media ( prefers-reduced-motion :no-preference )",
        "@media (min-width: 700px)",
      ].map(wishOf),
    ).toEqual([
      "reduce",
      "reduce",
      "reduce",
      "reduce",
      "no-preference",
      "no-preference",
      undefined,
    ]);
  });

  // Keyframes of code name the theme's distances and angles, never their own: theme.css is their one home. Every
  // keyframes given to `animate` is read, written in the call or in a constant; the only ones passed through are the
  // parameters of the helper itself and of the hero's sequence, whose arrays are its named RISE and DROP.
  test("no keyframe of code names a distance or an angle", () => {
    const code = files.filter(({ name }) => name.endsWith(".ts"));
    const passed = code.flatMap(({ name, source }) =>
      keyframesIn(source).passed.map((keyframes) => `${name}: ${keyframes}`),
    );
    expect(passed).toEqual(["arrival.ts: keyframes", "sections/hero.ts: keyframes"]);
    const read = code.flatMap(({ source }) => keyframesIn(source).written);
    expect(read.some((block) => block.includes("REEL"))).toBe(true);
    const named = code.flatMap(({ name, source }) =>
      keyframesIn(source).written.flatMap((block) =>
        [...block.matchAll(MEASURE)].map(([measure]) => `${name}: ${measure}`),
      ),
    );
    expect(named).toEqual([]);
  });

  // A frame loop draws what it was told; it never asks the page where things stand, which would make the page lay
  // itself out again on every frame. A drawing reads the page only when its size changes, in its ResizeObserver.
  // A tripwire on the files that draw frames, not a proof: a read hidden in another module would pass it.
  test("frame loops never read layout or computed style", () => {
    expect(drawing.length).toBeGreaterThan(5);
    const reads = drawing.flatMap(({ name, source }) =>
      [...withoutCallbacksOf(source, "new ResizeObserver(").matchAll(READS_THE_PAGE)].map(
        ([read]) => `${name}: ${read}`,
      ),
    );
    expect(reads).toEqual([]);
  });

  // The type checker is never silenced: no assertion but `as const`, in the site or in its tests.
  // The scanner the guards read code through: a pattern is emptied wherever it opens, a division is kept.
  test("the code scanner tells a pattern from a division", () => {
    expect(codeOf('(s) => /a"b as c/.test(s)')).toBe("(s) => /./.test(s)");
    expect(codeOf("return /x as y/;")).toBe("return /./;");
    expect(codeOf("a / b / c")).toBe("a / b / c");
    expect(codeOf("f(x) / 2 + y[0] / 3")).toBe("f(x) / 2 + y[0] / 3");
    expect(codeOf("i++ / 2")).toBe("i++ / 2");
    expect(codeOf("a = b // c as d\ne")).toBe("a = b \ne");
    expect(codeOf("s.split(/[^/]\\/(?!\\/)/).map(f)")).toBe("s.split(/./).map(f)");
    expect(codeOf(`\`a \${x as Y} b \${c ? \`\${d}/\` : ""}\` / 2`)).toBe(
      `\`\${x as Y}\${c ? \`\${d}\` : ""}\` / 2`,
    );
    expect(codeOf("a /* b")).toBe("a ");
  });

  // A reading that slips out of step leaves a bracket open or closes one twice; every source reads balanced.
  test("the code scanner reads every source in step", () => {
    const PAIRS: Record<string, string> = { ")": "(", "]": "[", "}": "{" };
    const unbalanced = scripts.flatMap(({ name, source }) => {
      const open: string[] = [];
      for (const char of codeOf(source).replace(/\/\.\//g, "")) {
        if ("([{".includes(char)) open.push(char);
        else if (char in PAIRS && open.pop() !== PAIRS[char]) return [name];
      }
      return open.length === 0 ? [] : [name];
    });
    expect(unbalanced).toEqual([]);
  });

  test("the site asserts no type", () => {
    const asserted = scripts.flatMap(({ name, source }) =>
      [
        ...codeOf(source)
          .replaceAll(RENAMES, "")
          .matchAll(/[\w)\]}>"'`]\s+as\s+(?!const\b)[\w{[(]/g),
      ].map(([found]) => `${name}: ${found}`),
    );
    expect(asserted).toEqual([]);
  });

  // A frame loop writes text through writeText, which leaves the same words alone: site/dom.ts is its one home.
  test("frame loops write text only when it changed", () => {
    const writes = drawing
      .filter(({ name }) => name !== "dom.ts")
      .flatMap(({ name, source }) =>
        [...source.matchAll(/\.textContent\s*=(?!=)/g)].map(([write]) => `${name}: ${write}`),
      );
    expect(writes).toEqual([]);
  });

  // What a drawing starts ends with its life through one helper, which also acts when the life has already ended.
  test("only site/lifetime.ts listens for the end of a life", () => {
    const listening = files.filter(
      ({ name, source }) => name.endsWith(".ts") && /addEventListener\(\s*"abort"/.test(source),
    );
    expect(listening.map(({ name }) => name)).toEqual(["lifetime.ts"]);
  });

  // An arrival ends by time, never by frames drawn: frames come from site/dom.ts alone, and nothing there gives a promise
  // that frames would keep.
  test("frames are asked for in site/dom.ts only, and nothing waits for them", () => {
    const asking = files.filter(
      ({ name, source }) => name.endsWith(".ts") && source.includes("requestAnimationFrame("),
    );
    expect(asking.map(({ name }) => name)).toEqual(["dom.ts"]);
    const helpers = sourceOf("dom.ts").split(/\n(?=export )/);
    const waited = helpers.filter(
      (helper) => helper.includes("requestAnimationFrame(") && helper.includes("Promise"),
    );
    expect(waited).toEqual([]);
  });

  // A section starts to come in on a line of the window, which any section reaches; a part of a tall section might
  // never be on the screen.
  test("a section comes in on a line of the window, not on a part of itself", () => {
    const comingIn = sourceOf("arrival.ts").split("export function comingIn")[1] ?? "";
    for (const part of ["rootMargin", 'distanceOf("--comes-in-above")'])
      expect(comingIn).toContain(part);
    expect(comingIn).not.toContain("threshold");
  });

  // A media query cannot read a custom property: the widths are named once in the theme, and every
  // query of the site must be one of them.
  test("the width of every media query is a breakpoint named in the theme", () => {
    const theme = files.find(({ name }) => name === "theme.css")?.source ?? "";
    const named = [...theme.matchAll(/--bp-[a-z]+:\s*(\d+)px/g)].map((one) => one[1]);
    expect(named.length).toBe(2);
    for (const { name, source } of files.filter(({ name }) => name.endsWith(".css"))) {
      for (const [, width] of source.matchAll(/@media \((?:max|min)-width:\s*(\d+)px\)/g)) {
        expect([name, named]).toEqual([name, expect.arrayContaining([width])]);
      }
    }
  });

  // One stylesheet serves the home and the docs, and a docs section may share the id of a home section
  // (the docs have an "install" too). The rules of a home section therefore live under the home's own
  // root, and the docs page is not under it.
  test("no selector of a home section can match an element of a docs page", () => {
    const css =
      files.find(({ name }) => name === "page.css")?.source.replace(/\/\*[\s\S]*?\*\//g, "") ?? "";
    const page = (name: string) => files.find((file) => file.name === name)?.source ?? "";
    expect(page("index.html")).toMatch(/<body class="home">/);
    expect(page("docs.html")).not.toMatch(/<body[^>]*\bclass=/);
    const leaks: string[] = [];
    for (const [, prelude = ""] of css.matchAll(/([^{}]+)\{/g)) {
      if (prelude.trim().startsWith("@")) continue;
      for (const selector of prelude.split(",").map((one) => one.trim())) {
        if (/#(install|how|memory|hood)\b(?!-)/.test(selector) && !selector.startsWith(".home ")) {
          leaks.push(selector);
        }
      }
    }
    expect(leaks).toEqual([]);
  });

  test("every section has its link, in the order of the page", () => {
    const page = files.find(({ name }) => name === "index.html")?.source ?? "";
    const sections = [...page.matchAll(/<section id="([^"]+)"/g)].map((one) => one[1]);
    expect(Object.keys(en.nav)).toEqual(sections.map(String));
  });

  test("the menu holds only sections; the footer and the install name the docs in both languages", () => {
    for (const language of ["en", "fr"] as const) {
      const words = wordsIn(language);
      expect(menu(words, "").map(({ href }) => href)).toEqual(
        Object.keys(words.nav).map((id) => `#${id}`),
      );
      for (const name of Object.values(words.links)) expect(name).not.toBe("");
      expect(words.install.guide).not.toBe("");
    }
  });

  test("a page knows its address, and an address its page", () => {
    for (const page of PAGES) {
      const path = pageAt("/menisk/fr/", page);
      expect(pageOf(path)).toBe(page);
      expect(new URL(homeFrom(page), `https://menisk.test${path}`).pathname).toBe("/menisk/fr/");
    }
    expect(pageOf("/menisk/fr/")).toBeUndefined();
    // The text may name a folder of the repository: it is words, not an address.
    for (const { name, source } of files)
      if (name !== "pages.ts" && !name.startsWith("text/"))
        expect(source, `${name} writes an address of its own`).not.toMatch(
          /["'`](?:\$\{[^}]+\})?(?:docs|legal)\/(?![a-z-]+\.md)/,
        );
  });

  test("the legal page is not one of the docs: the footer alone leads to it, in both languages", () => {
    expect(DOCS.map(String)).not.toContain("legal");
    expect(FOLDERS.legal).toBe("legal");
    const footer = files.find(({ name }) => name === "sections/footer.ts")?.source ?? "";
    expect(footer).toContain('link(legal, pageAt(path, "legal"))');
    for (const language of ["en", "fr"] as const) {
      const doc = docIn(language, "legal");
      expect(Object.keys(wordsIn(language).docs.pages)).toEqual([...DOCS]);
      expect(doc.sections.map(({ id }) => id)).toEqual(["notice", "privacy"]);
      const text = JSON.stringify(doc);
      for (const must of [
        "GitHub, Inc.",
        "88 Colin P. Kelly",
        "localStorage",
        "MENISK_NO_UPDATE_CHECK",
        "2026",
      ])
        expect(text).toContain(must);
    }
  });

  test("every change of view goes through site/transition.ts", () => {
    const calling = files.filter(
      ({ name, source }) => name.endsWith(".ts") && source.includes("startViewTransition"),
    );
    expect(calling.map(({ name }) => name)).toEqual(["transition.ts"]);
  });

  test("a change of language is made at once, with no transition of its own", () => {
    const own = (name: string) => files.find((one) => one.name === name)?.source ?? "";
    expect(own("transition.ts")).toContain('INSTANT: readonly Kind[] = ["language"]');
    expect(own("page.css")).not.toContain('data-change="language"');
  });

  test("a link that leaves the site is made in one place, with its arrow and its own tab", () => {
    // The arrow (`external`) and the tab (`target`) are written in site/dom.ts only.
    const marking = files.filter(
      ({ name, source }) => name.endsWith(".ts") && /["'.]external\b|_blank|noopener/.test(source),
    );
    expect(marking.map(({ name }) => name)).toEqual(["dom.ts"]);
    const attributes = new Map<string, string>();
    const classes = new Set<string>();
    leaving(
      {
        classList: {
          add: (...names: string[]) => {
            for (const one of names) classes.add(one);
          },
        },
        setAttribute: (key: string, value: string) => {
          attributes.set(key, value);
        },
      },
      "https://github.com/x/y",
    );
    expect(attributes.get("href")).toBe("https://github.com/x/y");
    expect(classes.has("external")).toBe(true);
    expect(attributes.get("target")).toBe("_blank");
    expect(attributes.get("rel")).toBe("noopener noreferrer");
  });

  test("an address is the same page in the other language", () => {
    expect(addressIn("/", "fr")).toBe("/fr/");
    expect(addressIn("/fr/", "en")).toBe("/en/");
    expect(addressIn("/menisk/docs/", "fr")).toBe("/menisk/fr/docs/");
    expect(addressIn("/menisk/fr/docs/architecture/", "en")).toBe("/menisk/en/docs/architecture/");
    expect(addressIn("/en/docs", "fr")).toBe("/fr/docs");
    expect(addressIn("/menisk/legal/", "fr")).toBe("/menisk/fr/legal/");
    expect(addressIn("/menisk/fr/legal/", "en")).toBe("/menisk/en/legal/");
  });

  test("its agents stay within the machine, and each of them gets its turn", () => {
    const { agents, capacity, advance } = simulate({ memory: 16, cores: 10 });
    const ran = new Set<string>();
    for (let second = 0; second < 3600; second++) {
      advance(1);
      const running = agents.filter(({ state }) => state === "running");
      const used = running.reduce((sum, { job }) => sum + job.cost, 0);
      expect(used).toBeLessThanOrEqual(capacity.large.memory);
      for (const { folder, job } of running) ran.add(`${folder} ${job.command}`);
    }
    expect(ran.size).toBe(10);
  });
});

// What crawlers and link previews read: they run no JavaScript, so it is checked in the built HTML.
describe("site metadata", () => {
  const DIST = join(ROOT, "site", "dist");
  // The pages are the ones the build makes now, not the ones a build left behind.
  const made = Bun.spawnSync(["bun", join(ROOT, "site", "build.ts")], { stderr: "pipe" });
  if (!made.success) throw new Error(made.stderr.toString());
  const built = readdirSync(DIST, { recursive: true, encoding: "utf8" }).filter((name) =>
    name.endsWith("index.html"),
  );
  const pages = built.map((name) => {
    const html = readFileSync(join(DIST, name), "utf8");
    const one = (pattern: RegExp) => html.match(pattern)?.[1] ?? "";
    return {
      name,
      folder: name.split("/")[0] ?? "",
      html,
      lang: one(/<html lang="([^"]+)"/),
      title: one(/<title>([^<]+)<\/title>/),
      description: one(/<meta name="description" content="([^"]+)"/),
      canonical: one(/<link rel="canonical" href="([^"]+)"/),
      image: one(/<meta property="og:image" content="([^"]+)"/),
    };
  });

  const isHome = (name: string) => /^(?:(?:en|fr)\/)?index\.html$/.test(name);

  test("the build made the pages", () => {
    expect(pages.length).toBe(allPages().length);
  });

  test.each(pages)("$name has its language, title, description and canonical address", (page) => {
    const language = page.folder === "fr" ? "fr" : "en";
    expect(page.lang).toBe(language);
    expect(page.title).not.toBe("");
    expect(page.description).not.toBe("");
    if (isHome(page.name)) expect(page.description).toBe(wordsIn(language).meta.description);
    expect(page.canonical.startsWith(SITE)).toBe(true);
    expect(page.html).toContain(
      `<meta property="og:locale" content="${language === "fr" ? "fr_FR" : "en_US"}">`,
    );
  });

  test.each(pages)("$name names its alternates, its card and its Open Graph fields", (page) => {
    for (const hreflang of ["en", "fr", "x-default"])
      expect(page.html).toContain(`<link rel="alternate" hreflang="${hreflang}" href="${SITE}`);
    expect(page.image).toBe(`${SITE}${IMAGE.file}`);
    expect(existsSync(join(DIST, IMAGE.file))).toBe(true);
    for (const field of ["og:title", "og:description", "og:url", "og:image:alt", "og:site_name"])
      expect(page.html).toContain(`<meta property="${field}" content="`);
    expect(page.html).toContain('<meta property="og:image:width" content="1280">');
    expect(page.html).toContain('<meta property="og:image:height" content="640">');
    expect(page.html).toContain('<meta name="twitter:card" content="summary_large_image">');
    expect(page.html).toContain('<meta name="twitter:image" content="');
  });

  test("a title belongs to one page of a language", () => {
    for (const folder of ["en", "fr"]) {
      const titles = pages.filter((page) => page.folder === folder).map((page) => page.title);
      expect(new Set(titles).size).toBe(titles.length);
    }
  });

  test("the home pages describe the application in structured data", () => {
    const homes = pages.filter(({ name }) => isHome(name));
    expect(homes.length).toBe(3);
    for (const page of homes) {
      const json =
        page.html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)?.[1] ?? "";
      expect(JSON.parse(json)).toMatchObject({
        "@type": "SoftwareApplication",
        name: "Menisk",
        operatingSystem: "macOS, Linux",
        applicationCategory: "DeveloperApplication",
        offers: { price: 0 },
        downloadUrl: INSTALL_SCRIPT,
        codeRepository: SOURCE,
        url: page.canonical,
      });
    }
  });

  test("the sitemap lists every page and robots.txt points to it", () => {
    const map = readFileSync(join(DIST, "sitemap.xml"), "utf8");
    const listed = [...map.matchAll(/<loc>([^<]+)<\/loc>/g)].map((one) => one[1]);
    expect(listed.sort()).toEqual(
      allPages()
        .map(({ kind, language }) => addressOfPage(kind, language))
        .sort(),
    );
    expect(listed.sort()).toEqual(pages.map((page) => page.canonical).sort());
    expect(readFileSync(join(DIST, "robots.txt"), "utf8")).toContain(`Sitemap: ${SITE}sitemap.xml`);
  });

  test("the page of a missing address is not indexed", () => {
    expect(readFileSync(join(DIST, "404.html"), "utf8")).toContain(
      '<meta name="robots" content="noindex">',
    );
  });
});

describe("the measured commands", () => {
  // The share the page shows is computed from the cubes: the sides share all the memory, each by what its cubes weigh.
  test("the share of each side is its cubes' part of all the memory", () => {
    expect(MEMORY_MEASURED).toBe(memoryIn(BIG) + memoryIn(SMALL));
    expect(shareOf(BIG)).toBe(memoryIn(BIG) / MEMORY_MEASURED);
    expect(shareOf(BIG) + shareOf(SMALL)).toBeCloseTo(1);
  });

  // The share is said in one place: text/measures.ts writes it from the cubes with no number of its own, and the page's
  // texts state no percentage.
  test("nothing else states the share", () => {
    const saying = files.filter(({ source }) => source.includes("shareOf("));
    expect(saying.map(({ name }) => name)).toEqual(["text/measures.ts"]);
    expect(sourceOf("text/measures.ts").match(/\d/g) ?? []).toEqual([]);
    const stated = ["text/en.ts", "text/fr.ts"].flatMap((name) =>
      [...sourceOf(name).matchAll(/\d[\s\u00a0\u202f]*%/g)].map(([found]) => `${name}: ${found}`),
    );
    expect(stated).toEqual([]);
  });

  // What the page says of the measured facts takes every count and share it states; none is written in a text.
  test("the texts of the measured facts take every count and share they say", () => {
    for (const language of SPOKEN) {
      const { memory, footer } = wordsIn(language);
      const said = memory.title("<big>", "<all>", "<share>");
      for (const part of ["<big>", "<all>", "<share>"])
        expect([language, said]).toEqual([language, expect.stringContaining(part)]);
      expect([language, footer("<commands>")]).toEqual([
        language,
        expect.stringContaining("<commands>"),
      ]);
    }
  });

  test("the page says the measured facts as the formatters of its language write them", () => {
    for (const language of SPOKEN) {
      const words = wordsIn(language);
      const { count, figure, fraction, percent } = words;
      expect(memoryTitle(words)).toBe(
        words.memory.title(count(cubesIn(BIG)), count(cubesIn(MEASURED)), fraction(shareOf(BIG))),
      );
      expect(sidesOf(words)).toEqual([
        { cubes: `${figure(cubesIn(BIG))} ${words.memory.big}`, share: percent(shareOf(BIG)) },
        { cubes: `${figure(cubesIn(SMALL))} ${words.memory.few}`, share: percent(shareOf(SMALL)) },
      ]);
      expect(footerNote(words)).toBe(words.footer(count(COMMANDS_MEASURED)));
    }
  });

  test("the count of the commands is written in one place, never in a text", () => {
    const typed = files.filter(
      ({ name, source }) => name !== "measured.ts" && /4[\s,.\u00a0\u202f]?042/.test(source),
    );
    expect(typed.map(({ name }) => name)).toEqual([]);
  });
});

describe("a share in words", () => {
  for (const language of SPOKEN)
    test(`is the nearest simple fraction within the tolerance, else a percentage (${language})`, () => {
      const words = wordsIn(language);
      for (const { name, part } of FRACTIONS) {
        expect(words.fraction(part)).toBe(words.fractions[name]);
        expect(words.fraction(part + FRACTION_TOLERANCE / 2)).toBe(words.fractions[name]);
        expect(words.fraction(part - FRACTION_TOLERANCE / 2)).toBe(words.fractions[name]);
      }
      // Half of the smallest fraction is further from every fraction than the tolerance.
      const [smallest] = FRACTIONS;
      const far = smallest.part / 2;
      expect(words.fraction(far)).toBe(words.fractions.percent(words.percent(far)));
    });
});

describe("a count in a sentence", () => {
  for (const language of SPOKEN)
    test(`is in words up to the limit, in figures above it (${language})`, () => {
      const { count, figure } = wordsIn(language);
      for (let amount = 0; amount <= IN_WORDS_UP_TO; amount++)
        expect([amount, count(amount)]).toEqual([amount, expect.not.stringMatching(/\d/)]);
      for (const above of [IN_WORDS_UP_TO + 1, COMMANDS_MEASURED])
        expect([above, count(above)]).toEqual([above, figure(above)]);
    });

  test("is written as each language writes it", () => {
    const en = wordsIn("en");
    const fr = wordsIn("fr");
    expect([5, 42, 100].map(en.count)).toEqual(["five", "forty-two", "a hundred"]);
    expect(en.count(4042)).toBe("4,042");
    expect([1, 5, 17, 21, 71, 80, 81, 91, 100].map(fr.count)).toEqual([
      "une",
      "cinq",
      "dix-sept",
      "vingt et une",
      "soixante et onze",
      "quatre-vingts",
      "quatre-vingt-une",
      "quatre-vingt-onze",
      "cent",
    ]);
    expect(fr.count(4042)).toBe("4\u00a0042");
  });

  test("begins a sentence with a capital, through one helper", () => {
    expect(capitalised("cinq commandes")).toBe("Cinq commandes");
    const capitalising = files.filter(({ source }) =>
      /toUpperCase\(|toLocaleUpperCase\(/.test(source),
    );
    expect(capitalising.map(({ name }) => name)).toEqual(["text/numbers.ts"]);
  });

  test("says how many commands run and wait, the verb agreeing with the count", () => {
    const say = (language: Language) => {
      const { memory } = wordsIn(language);
      return [0, 1, 2, 21].map((n) => `${memory.run(n)}, ${memory.wait(n)}.`);
    };
    expect(say("en")).toEqual([
      "None run, none wait.",
      "One runs, one waits.",
      "Two run, two wait.",
      "Twenty-one run, twenty-one wait.",
    ]);
    expect(say("fr")).toEqual([
      "Aucune tournent, aucune attendent.",
      "Une tourne, une attend.",
      "Deux tournent, deux attendent.",
      "Vingt et une tournent, vingt et une attendent.",
    ]);
  });

  // The sentences the owner approved, word for word.
  test("reads in the page as the owner approved it", () => {
    const en = wordsIn("en");
    const fr = wordsIn("fr");
    expect(memoryTitle(fr)).toBe("Cinq commandes sur cent prennent la moitié de la mémoire.");
    expect(footerNote(fr)).toBe(
      "Rien n’est inventé ici\u00a0: les cubes viennent de 4\u00a0042 vraies commandes mesurées, et la file tourne avec le vrai code de Menisk.",
    );
    expect(memoryTitle(en)).toBe("Five commands in a hundred take half the memory.");
    expect(footerNote(en)).toBe(
      "Nothing here is made up: the cubes come from 4,042 real measured commands, and the queue runs on Menisk’s own code.",
    );
  });
});
