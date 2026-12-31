import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import frame from "../site/build/frame.ts";
import { addressOfPage, allPages, IMAGE, placeOf } from "../site/build/head.ts";
import { PUBLISHED } from "../site/build/pages.ts";
import shown, { SHOWN } from "../site/build/shown.ts";
import { textPageOf } from "../site/build/texts.ts";
import { written } from "../site/build/written.ts";
import { controlsOf, livelyOf } from "../site/kit/build/controls.ts";
import { attributesOf, textsOf } from "../site/kit/build/elements.ts";
import { scriptOf } from "../site/kit/build/written.ts";
import { rootOf, rulesOf, selectorsOf } from "../site/kit/css.ts";
import { leaving } from "../site/kit/dom.ts";
import { FONT_LICENCES } from "../site/kit/fonts.ts";
import { paperOf } from "../site/kit/head.ts";
import { menu } from "../site/kit/menu.ts";
import { DISTANCES, EASES, PLACE, REEL, TIMES } from "../site/kit/motion.ts";
import { homeSaidBy } from "../site/kit/names.ts";
import { SCRIPT_STATE } from "../site/kit/script.ts";
import {
  BIG,
  COMMANDS_MEASURED,
  cubesIn,
  HOOK_MS,
  MEASURED,
  MEMORY_MEASURED,
  memoryIn,
  PARTS,
  SMALL,
  shareOf,
} from "../site/measured.ts";
import { DOCS, pageOf, SITE_PAGES, type TextKind } from "../site/pages.ts";
import { AUTHOR, DEMO_COST_GB, INSTALL_SCRIPT, SITE, SOURCE } from "../site/repository.ts";
import { PILE_ROOM, pilesOf } from "../site/sections/balance.ts";
import { LAST } from "../site/sections/climb.ts";
import { advanceByFrame, simulate } from "../site/simulation.ts";
import { en } from "../site/text/en.ts";
import { footerNote, memoryTitle, sidesOf } from "../site/text/measures.ts";
import { capitalised, daysIn, IN_WORDS_UP_TO } from "../site/text/numbers.ts";
import {
  FRACTION_TOLERANCE,
  FRACTIONS,
  LANGUAGE_CODES,
  LANGUAGES,
  type Language,
  wordsIn,
} from "../site/text/words.ts";
import { AGENTS } from "../src/adapters/agents/index.ts";
import { parseJson } from "../src/domain/json.ts";
import { SHORTEST_PAUSE } from "../src/domain/memory-watch.ts";
import { PASS_LIFE } from "../src/domain/pass-life.ts";
import { SECOND } from "../src/domain/units.ts";
import { isBuildSheet, readSourceTree } from "./source-tree.ts";

const ROOT = join(import.meta.dir, "..");
const { files, sourceOf } = readSourceTree(
  join(ROOT, "site"),
  "site",
  (name) => /\.(ts|css|html)$/.test(name) && !name.startsWith("dist"),
);

/** The code of the site as the transpiler reads it: what is no code, comments first, is gone. */
const TS = new Bun.Transpiler({ loader: "ts" });

/** The files that draw frames: the drawings, the scene, the reel, and any that runs a frame loop. */
const drawing = files.filter(
  ({ name, source }) =>
    name.endsWith(".ts") &&
    (/^(?:draw|scene)\//.test(name) ||
      /^kit\/(?:block|label|reel|svg)\.ts$/.test(name) ||
      /whileSeen\(|frameLoop\(/.test(source)),
);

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
/** The stylesheets that name the values, the kit's sizes then the site's colours; and the ones that use them. */
const VALUES = ["kit/scale.css", "theme.css"];
/** Those of the pages. */
const sheets = files.filter(({ name }) => name.endsWith(".css") && !isBuildSheet(name));
const TOKENS = VALUES.map(sourceOf).join("\n");
const RULES = sheets
  .filter(({ name }) => !VALUES.includes(name))
  .map(({ source }) => source)
  .join("\n");
/** The tokens of scale.css that its reduce rule sets to 0s: what moves with them stops by itself. */
const zeroed = rulesOf(sourceOf("kit/scale.css"))
  .filter(({ within }) => forLess(within))
  .flatMap(({ declarations }) => declarations)
  .filter((one) => /^--[\w-]+:\s*0s$/.test(one))
  .map((one) => one.split(":")[0] ?? "");
const MOTION = /^(?:animation|transition)(?:-[a-z-]+)?\s*:\s*(.*)$/s;
const LITERAL_TIME = /(?<![\w-])\d*\.?\d+m?s\b/;
/** The changes of page have their one rule of calm (base.css); every other motion of CSS is a transition of the
    interface, on a token that calm zeroes. */
const OF_A_CHANGE_OF_PAGE = "::view-transition-";

/** The title of a page under the home page, and those of its parts. */
function headed(kind: TextKind, language: Language): [string, string[]] {
  const { title, parts } = textPageOf(kind, language);
  return [title, parts.map((one) => one.title)];
}

describe("site", () => {
  test.each(files.filter(({ name }) => !VALUES.includes(name)))(
    "$name takes its colours from the theme",
    ({ source }) => {
      expect(source.match(/#[0-9a-f]{3,8}\b(?!-)|\b(rgb|hsl|oklch)a?\(/gi) ?? []).toEqual([]);
    },
  );

  // The page shows what the program does because it runs its rules, and what it prints through the one module the
  // build makes of it (build/shown.ts) or its own pure modules of cli/, which architecture.test.ts holds pure.
  // The build runs on Bun beside the page, it is not part of it; what the kit gives it is held by site-kit.test.ts.
  test.each(files.filter(({ name }) => !/^(kit\/)?build[./]/.test(name)))(
    "$name imports only the site, the domain and the drawing of the program",
    ({ name, source }) => {
      for (const [, target = ""] of source.matchAll(/\bfrom "([^"]+)"/g)) {
        if (target === SHOWN) continue;
        const path = normalize(join("site", dirname(name), target));
        // The manifest of the program: its version is the one the site shows (repository.ts).
        const owned = /^(site|src\/(domain|cli))\//.test(path) || path === "package.json";
        expect(target.startsWith(".") && owned).toBe(true);
      }
    },
  );

  // Whether the reader asked for less movement has one reader, site/kit/motion.ts, which follows its changes: a second one
  // could disagree, and a list read while it is listened to can lose a change in Chrome.
  test("only site/kit/motion.ts asks whether the reader wants less movement", () => {
    const readers = files.filter(
      ({ name, source }) => name.endsWith(".ts") && /prefers-reduced-motion/.test(source),
    );
    expect(readers.map(({ name }) => name)).toEqual(["kit/motion.ts"]);
  });

  // "Less motion" has one decider per motion. In CSS a reduce rule is only one of its two homes there: the tokens of
  // the interface (scale.css) and the changes of page.
  test("in CSS, a reduce rule is one of the homes of less motion", () => {
    const strays = sheets.flatMap(({ name, source }) =>
      rulesOf(source)
        .filter(({ within }) => forLess(within))
        .filter(({ selector }) =>
          name === "kit/scale.css" ? selector !== ":root" : !selector.includes(OF_A_CHANGE_OF_PAGE),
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
    const calm = rulesOf(RULES).filter(
      ({ within, selector }) => forLess(within) && selector.includes(OF_A_CHANGE_OF_PAGE),
    );
    const parts = calm.flatMap(({ selector }) => selectorsOf(selector));
    expect(parts.sort()).toEqual(
      ["group", "new", "old"].map((part) => `${OF_A_CHANGE_OF_PAGE}${part}(*)`),
    );
    expect(calm.flatMap(({ declarations }) => declarations)).toEqual(["animation: none"]);
  });

  test("no time or easing that code moves with is zeroed in CSS", () => {
    for (const token of [...TIMES, ...EASES]) expect(zeroed).not.toContain(token);
  });

  // The width of a part of a bar says a quantity: code widens it (`widen`, site/kit/coming.ts) with what CSS closes it with.
  test("a part of a bar settles as it opens and as it closes, and never goes past its width", () => {
    const tokens = rootOf(TOKENS);
    expect(tokens.get("--settle")).toBe("var(--settle-time) var(--ease-soft)");
    const part = rulesOf(RULES).find(({ selector }) => selector === ".jobs i");
    expect(part?.declarations).toContain("transition: width var(--settle)");
    const [, from, , to] =
      tokens
        .get("--ease-soft")
        ?.match(/[\d.]+/g)
        ?.map(Number) ?? [];
    for (const height of [from, to]) expect(height).toBeLessThanOrEqual(1);
  });

  // A cube is as big as its command is heavy: hung from the top of its window, a big one covered what is typed there.
  test("the cube of an agent's window stands on the line of its bar, whatever its size", () => {
    const rules = rulesOf(sourceOf("page.css"));
    // Every rule that names it, of any state and any width: a later one would move it again.
    const cube = rules
      .filter(({ selector }) =>
        selectorsOf(selector).some((one) =>
          /\.(?:agents|terminal)\b.*[\s>]svg(?![\w-])[^\s>+~]*$/.test(one),
        ),
      )
      .flatMap(({ declarations }) => declarations);
    const PLACED =
      /^(?:position|grid|align|place|top|bottom|inset|height|margin|translate|transform)\b/;
    // The area of the first row, which the bar fills, both of its lines said: an absolute box would else take the window.
    expect(cube.filter((one) => PLACED.test(one))).toEqual([
      "position: absolute",
      "grid-area: 1 / 1 / 2 / 2",
      "bottom: 0",
    ]);
    const window = rules.find(({ selector }) => selector === ".agents .terminal");
    expect(window?.declarations).toContain("display: grid");
    expect(window?.declarations).toContain("align-content: start");
  });

  test("every animation and transition of a stylesheet stops for who asks for less movement", () => {
    const moving = rulesOf(RULES)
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

  // What comes in on a page is decided in site/kit/arrival.ts: an animation that a stylesheet starts plays again under a
  // reader who has the page already, whenever its script draws it.
  test("a stylesheet starts no animation but those of a change of page", () => {
    const started = rulesOf(RULES).filter(({ declarations }) =>
      declarations.some((one) => /^animation(-name)?:/.test(one)),
    );
    expect(started.length).toBeGreaterThan(0);
    const strays = started
      .flatMap(({ selector }) => selectorsOf(selector))
      .filter((one) => !one.includes(OF_A_CHANGE_OF_PAGE));
    expect(strays).toEqual([]);
  });

  // The languages are named once, in the list of site/text/words.ts: no other code writes a code of one, or a pattern
  // of them. The texts of a language (en.ts, fr.ts) name their own.
  test("no code writes a language code but the list of the words of the site", () => {
    const alone = LANGUAGE_CODES.join("|");
    const listed = LANGUAGE_CODES.join("\\|");
    const LANGUAGE_WRITTEN = new RegExp(`["'\`](?:${alone})["'\`]|\\(${listed}\\)`, "g");
    const written = Object.fromEntries(
      files
        .filter(({ name }) => name.endsWith(".ts") && !/^text\/(?:en|fr|docs\/)/.test(name))
        .map(({ name, source }) => [name, TS.transformSync(source).match(LANGUAGE_WRITTEN)?.length])
        .filter(([, count]) => count),
    );
    expect(written).toEqual({ "text/words.ts": LANGUAGE_CODES.length });
  });

  // The names code moves and CSS defines are checked on both sides: a rename on one side fails here.
  test("what code moves with is defined by CSS, at rest where code expects it", () => {
    const css = sourceOf("kit/base.css");
    expect(css.match(new RegExp(`@property ${REEL} \\{[^}]*initial-value: ([^;]+);`))?.[1]).toBe(
      "0",
    );
    expect(css).toContain(`translate: 0 calc((var(${PLACE}) - var(${REEL})) * 100%);`);
    // Tokens that code names are read in its literals (a comment is no code to the transpiler), and the tokens that
    // scale.css and the theme define in their `:root` rules.
    const named = files
      .filter(({ name }) => name.endsWith(".ts"))
      .flatMap(({ source }) => [...TS.transformSync(source).matchAll(/var\((--[\w-]+)\)/g)])
      .map(([, token]) => token ?? "");
    const defined = [...rootOf(TOKENS).keys()];
    expect(TS.transformSync("// var(--gone)\nexport const a = `var(--kept)`;")).not.toContain(
      "gone",
    );
    expect(named.length).toBeGreaterThan(0);
    for (const token of [...TIMES, ...EASES, ...DISTANCES, ...named])
      expect([token, defined.includes(token)]).toEqual([token, true]);
  });

  test("a token counts as defined only by a `:root` rule that stands in no at-rule", () => {
    const css =
      "@layer a, b; :root { --kept: 1px; } @media (min-width: 700px) { :root { --media-only: 2px; } }";
    expect([...rootOf(css).keys()]).toEqual(["--kept"]);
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

  // A frame loop writes text through writeText, which leaves the same words alone: site/kit/dom.ts is its one home.
  test("frame loops write text only when it changed", () => {
    const writes = drawing
      .filter(({ name }) => name !== "kit/dom.ts")
      .flatMap(({ name, source }) =>
        [...source.matchAll(/\.textContent\s*=(?!=)/g)].map(([write]) => `${name}: ${write}`),
      );
    expect(writes).toEqual([]);
  });

  // What a drawing starts ends with its life through one helper, which also acts when the life has already ended.
  test("only site/kit/lifetime.ts listens for the end of a life", () => {
    const listening = files.filter(
      ({ name, source }) => name.endsWith(".ts") && /addEventListener\(\s*"abort"/.test(source),
    );
    expect(listening.map(({ name }) => name)).toEqual(["kit/lifetime.ts"]);
  });

  // An arrival ends by time, never by frames drawn: frames come from site/kit/dom.ts alone, and nothing there gives a promise
  // that frames would keep.
  test("frames are asked for in site/kit/dom.ts only, and nothing waits for them", () => {
    const asking = files.filter(
      ({ name, source }) => name.endsWith(".ts") && source.includes("requestAnimationFrame("),
    );
    expect(asking.map(({ name }) => name)).toEqual(["kit/dom.ts"]);
    const helpers = sourceOf("kit/dom.ts").split(/\n(?=export )/);
    const waited = helpers.filter(
      (helper) => helper.includes("requestAnimationFrame(") && helper.includes("Promise"),
    );
    expect(waited).toEqual([]);
  });

  // A measure of the theme that a stylesheet writes again, for the job its token does, is a copy that nothing keeps in step:
  // it is written as the token. A scale is told by its jobs: spaces are left to padding, margins and gaps, corners to
  // radius, widths to widths.
  describe("a scale of the theme is written as its token", () => {
    const SPACES = /^--space-\d$/;
    const SCALES = [
      {
        tokens: SPACES,
        jobs: /^(?:padding|margin|gap|row-gap|column-gap|inset|top|right|bottom|left|scroll-padding)(?:-[a-z]+)*$/,
      },
      { tokens: /^--round-\d$/, jobs: /^border(?:-[a-z]+)*-radius$/ },
      { tokens: /^--(?:[a-z]+-)?(?:width|column)$|^--page$/, jobs: /^(?:min-|max-)?width$/ },
    ];
    const MEASURE = /(?<![\w.-])-?(?:\d*\.\d+|[1-9]\d*)(?:px|r?em)(?![\w])/g;
    const themed = rulesOf(TOKENS)
      .filter(({ selector }) => selector === ":root")
      .flatMap(({ within, declarations }) =>
        declarations
          .map((declaration) => declaration.split(/:(.*)/s))
          .map(([token = "", value = ""]) => ({
            within,
            token: token.trim(),
            value: value.trim(),
          })),
      );
    /** The tokens of the theme with the value they have in a rule standing in `within`: the root's, then those of the
        same at-rule (the phone's). */
    const inForce = (within: string[]) => {
      const values = new Map<string, string>();
      for (const rule of themed)
        if (rule.within.length === 0 || rule.within.join() === within.join())
          values.set(rule.token, rule.value);
      return [...values].map(([token, value]) => ({ token, value }));
    };
    const rootValues = inForce([]);

    test("is held by tokens of the theme", () => {
      for (const { tokens } of SCALES)
        expect(rootValues.filter(({ token }) => tokens.test(token)).length).toBeGreaterThan(1);
    });

    /** The declarations of a stylesheet that write a measure which a token of the theme has, in force where they stand. */
    const copiesIn = (css: string) =>
      rulesOf(css).flatMap(({ within, selector, declarations }) =>
        declarations.flatMap((declaration) => {
          const [property = "", value = ""] = declaration.split(/:(.*)/s).map((one) => one.trim());
          return SCALES.filter(({ jobs }) => jobs.test(property)).flatMap(({ tokens }) =>
            [...value.matchAll(MEASURE)]
              .map(([measure]) => measure)
              .flatMap((measure) =>
                inForce(within)
                  .filter((root) => tokens.test(root.token) && root.value === measure)
                  .map((root) => `${selector} { ${declaration} } is ${root.token}`),
              ),
          );
        }),
      );

    test("is not written again, where the phone changes a token too", () => {
      expect(copiesIn(RULES)).toEqual([]);
      const phone = themed.find(({ within, token }) => within.length > 0 && SPACES.test(token));
      expect(phone).toBeDefined();
      const copy = `@media (max-width: 700px) { .a { padding-top: ${phone?.value}; } }`;
      expect(copiesIn(copy)).toEqual([`.a { padding-top: ${phone?.value} } is ${phone?.token}`]);
      expect(copiesIn(`.a { padding-top: ${phone?.value}; }`)).toEqual([]);
    });
  });

  // A media query cannot read a custom property: the widths are named once in the theme, and every
  // query of the site must be one of them.
  test("the width of every media query is a breakpoint named in the theme", () => {
    const named = [...sourceOf("kit/scale.css").matchAll(/--bp-[a-z]+:\s*(\d+)px/g)].map(
      (one) => one[1],
    );
    expect(named.length).toBe(2);
    for (const { name, source } of sheets) {
      for (const [, width] of source.matchAll(/@media \((?:max|min)-width:\s*(\d+)px\)/g)) {
        expect([name, named]).toEqual([name, expect.arrayContaining([width])]);
      }
    }
  });

  /** What the rules of a stylesheet hide: each selector of theirs, after the at-rules and the rules it stands in. */
  const hiddenIn = (css: string) =>
    rulesOf(css)
      .filter(({ declarations }) =>
        declarations.some((one) =>
          /^(?:display: ?none|visibility: ?(?:hidden|collapse))/.test(one),
        ),
      )
      .flatMap(({ within, selector }) =>
        selectorsOf(selector).map((part) => [...within, part].join(" ")),
      );

  // Which columns a narrow window does without is the program's to say: each of its cells is marked `.spare`. A rule
  // that counts cells would be a second list of them.
  test("no stylesheet hides a column of a table by its position", () => {
    const TABLE =
      /\.(?:over|rows)\b|(?<![\w.#-])(?:table|t[dhr]|thead|tbody|tfoot|col|colgroup)(?![\w-])/;
    const counted = (css: string) =>
      hiddenIn(css).filter((one) => TABLE.test(one) && /:(?:nth|first|last|only)-|[+~]/.test(one));
    for (const { name, source } of sheets) expect([name, counted(source)]).toEqual([name, []]);
    expect(
      counted("@media (max-width: 700px) { .over th:nth-child(3), .over b { display: none; } }"),
    ).toEqual(["@media (max-width: 700px) .over th:nth-child(3)"]);
    expect(counted(".rows { td + td { visibility: collapse; } }")).toEqual([".rows td + td"]);
    for (const one of [
      ".home #how td:nth-child(3)",
      ":is(td, .cell):last-child",
      ".home #how :is(td, :not(b)):last-child",
      "tr > :first-child",
      ".home #how table > * > * > :nth-child(3)",
      "tfoot :last-child",
    ])
      expect(counted(`${one} { display: none; }`)).toEqual([one]);
    expect(counted(".td:first-child, #col + b, p:last-child { display: none; }")).toEqual([]);
  });

  test("one rule names the cells a narrow window does without: it hides them, and only there", () => {
    const naming = sheets
      .flatMap(({ source }) => rulesOf(source))
      .map(({ within, selector, declarations }) => [...within, selector, ...declarations].join(" "))
      .filter((rule) => /\.spare(?![\w-])/.test(rule));
    expect(naming).toEqual([
      expect.stringMatching(/^@media \(max-width: \d+px\) [^,]*\.spare display: ?none$/),
    ]);
  });

  // One stylesheet serves the home and the docs, and a docs section may share the id of a home section
  // (the docs have an "install" too). The rules of a home section therefore live under the home's own
  // root, and the docs page is not under it.
  test("no selector of a home section can match an element of a docs page", () => {
    const css = RULES.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(sourceOf("index.html")).toMatch(/<body class="home">/);
    expect(sourceOf("reading.html")).not.toMatch(/<body[^>]*\bclass=/);
    const leaks: string[] = [];
    for (const [, prelude = ""] of css.matchAll(/([^{}]+)\{/g)) {
      if (prelude.trim().startsWith("@")) continue;
      for (const selector of selectorsOf(prelude)) {
        if (/#(install|how|memory|hood)\b(?!-)/.test(selector) && !selector.startsWith(".home ")) {
          leaks.push(selector);
        }
      }
    }
    expect(leaks).toEqual([]);
  });

  test("every section has its link, in the order of the page", () => {
    const page = sourceOf("index.html");
    const sections = [...page.matchAll(/<section id="([^"]+)"/g)].map((one) => one[1]);
    expect(Object.keys(en.nav)).toEqual(sections.map(String));
  });

  test("the menu holds only sections; the footer and the install name the docs in both languages", () => {
    for (const language of ["en", "fr"] as const) {
      const words = wordsIn(language);
      expect(menu(words.nav, "").map(({ href }) => href)).toEqual(
        Object.keys(words.nav).map((id) => `#${id}`),
      );
      for (const name of Object.values(words.links)) expect(name).not.toBe("");
      expect(words.install.guide).not.toBe("");
    }
  });

  test("a page knows its address, and an address its page", () => {
    for (const page of SITE_PAGES.names.filter((name) => name !== "home")) {
      const path = `/menisk/${SITE_PAGES.folderOf(page, "fr")}`;
      expect(pageOf(path)).toBe(page);
      expect(SITE_PAGES.read(path).root).toBe("/menisk/");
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
    expect(SITE_PAGES.folderOf("legal", "")).toBe("legal/");
    const footer = sourceOf("sections/footer.ts");
    expect(footer).toContain('link(legal, linkTo("legal"))');
    for (const language of ["en", "fr"] as const) {
      const legal = textPageOf("legal", language);
      expect(Object.keys(wordsIn(language).docs.pages)).toEqual([...DOCS]);
      expect(legal.parts.map(({ id }) => id)).toEqual(["legal-notice", "privacy"]);
    }
  });

  test("a change of address inside a page goes through moveTo alone", () => {
    const strays = files.filter(
      ({ name, source }) => name !== "kit/dom.ts" && /\b(?:pushState|replaceState)\b/.test(source),
    );
    expect(strays.map(({ name }) => name)).toEqual([]);
  });

  test("every change of view goes through site/kit/transition.ts", () => {
    const calling = files.filter(
      ({ name, source }) => name.endsWith(".ts") && source.includes("startViewTransition"),
    );
    expect(calling.map(({ name }) => name)).toEqual(["kit/transition.ts"]);
  });

  // Each document has its own types of a transition, and a script of the page that comes in may run after its first
  // drawing: the sheet says the way, by what the HTML of the page holds. `:where` leaves a change of light, on the home
  // page too, to its own motion.
  test("the home page comes in the way back, and a page that names the way to it does not", () => {
    const back = rulesOf(sourceOf("kit/base.css"))
      .filter(({ declarations }) => declarations.some((one) => /^animation.*-back\b/.test(one)))
      .map(({ selector, declarations }) => [selector, ...declarations]);
    const HOME = ":root:where(:has(> body:not([data-home])))";
    expect(back).toEqual([
      [`${HOME}::view-transition-old(root)`, "animation-name: page-out-back"],
      [`${HOME}::view-transition-new(root)`, "animation-name: page-in-back"],
    ]);
    // Every HTML of the site, the page of a missing address too: the kit's build checks only those it writes a head for.
    for (const { name, source } of files.filter((one) => one.name.endsWith(".html")))
      expect([name, homeSaidBy(source) === undefined]).toEqual([name, name === "index.html"]);
  });

  test("a change of language is made at once, with no transition of its own", () => {
    expect(sourceOf("kit/transition.ts")).toContain('INSTANT: readonly Kind[] = ["language"]');
    expect(RULES).not.toContain('data-change="language"');
  });

  test("a link that leaves the site is made in one place, with its arrow and its own tab", () => {
    // The arrow (`external`) and the tab (`target`) are written in site/kit/dom.ts only.
    const marking = files.filter(
      ({ name, source }) => name.endsWith(".ts") && /["'.]external\b|_blank|noopener/.test(source),
    );
    expect(marking.map(({ name }) => name)).toEqual(["kit/dom.ts"]);
    const attributes = new Map<string, string>();
    const classes = new Set<string>();
    leaving(
      {
        classList: {
          add: (...names) => {
            for (const one of names) classes.add(one);
          },
        },
        setAttribute: (key, value) => {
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
    expect(SITE_PAGES.addressIn("/", "fr")).toBe("/fr/");
    expect(SITE_PAGES.addressIn("/fr/", "en")).toBe("/en/");
    expect(SITE_PAGES.addressIn("/menisk/docs/", "fr")).toBe("/menisk/fr/docs/");
    expect(SITE_PAGES.addressIn("/menisk/fr/docs/architecture/", "en")).toBe(
      "/menisk/en/docs/architecture/",
    );
    expect(SITE_PAGES.addressIn("/en/docs", "fr")).toBe("/fr/docs/");
    expect(SITE_PAGES.addressIn("/menisk/fr/index.html", "en")).toBe("/menisk/en/");
    expect(SITE_PAGES.addressIn("/menisk", "fr")).toBe("/menisk/fr/");
    expect(SITE_PAGES.addressIn("/menisk/legal/", "fr")).toBe("/menisk/fr/legal/");
    expect(SITE_PAGES.addressIn("/menisk/fr/legal/", "en")).toBe("/menisk/en/legal/");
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

  test("a job refused in the demo spends the patience of the queue, one second for each second", () => {
    const { agents, advance } = simulate({ memory: 16, cores: 10 });
    const spent = new Map<number, number>();
    let longest = 0;
    for (let second = 0; second < 600; second++) {
      advance(1);
      for (const { state, job } of agents) {
        if (state !== "waiting" || job.refusedFor === null) continue;
        const before = spent.get(job.id);
        expect(job.refusedFor).toBe(before === undefined ? 0 : before + 1000);
        spent.set(job.id, job.refusedFor);
        longest = Math.max(longest, job.refusedFor);
      }
    }
    expect(longest).toBeGreaterThan(0);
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

  const [sheet = "", ...moreSheets] = readdirSync(DIST).filter((name) => name.endsWith(".css"));
  if (moreSheets.length > 0) throw new Error("the build made more than one stylesheet");

  const isHome = (name: string) => /^(?:(?:en|fr)\/)?index\.html$/.test(name);

  test("the build made the pages", () => {
    expect(pages.length).toBe(allPages().length);
  });

  // The words of a page are in its HTML, for whoever reads it without running it (kit/build/written.ts).
  test.each(allPages())("the $kind page holds its headings, each once ($language)", (asked) => {
    const { kind, language } = asked;
    const { file, spoken } = placeOf(kind, language);
    const words = wordsIn(spoken);
    const html = readFileSync(join(DIST, file), "utf8");
    // A title may mark code between backticks: the page draws it, the words hold the marks.
    const said = (text: string) =>
      text.replaceAll("&nbsp;", " ").replaceAll("`", "").replace(/\s+/g, " ").trim();
    const headings = (level: 1 | 2) => textsOf(html, `h${level}`).map(said);
    const [first, second] =
      kind === "home"
        ? [
            words.hero
              .title(words.machines.unknown.name)
              .replaceAll("*", "")
              .replace("#", words.gigabytes(LAST.memory)),
            [words.how.title, memoryTitle(words), words.hood.title, words.install.title],
          ]
        : headed(kind, words.language);
    expect(headings(1)).toEqual([said(first)]);
    expect(headings(2)).toEqual(second.map(said));
    expect(html).not.toMatch(/data-written=""><\//);
  });

  test.each(allPages())("the $kind page names its menu and its author ($language)", (asked) => {
    const { file, spoken } = placeOf(asked.kind, asked.language);
    const html = readFileSync(join(DIST, file), "utf8");
    expect(attributesOf(html, "#nav", "aria-label")).toEqual([wordsIn(spoken).menu]);
    expect(textsOf(html, "#footer a")).toEqual([AUTHOR.name]);
    expect(attributesOf(html, "#footer a", "href")).toEqual([AUTHOR.url]);
  });

  test("under the hood, the one step that asks and is answered has a head at each end", () => {
    const html = readFileSync(join(DIST, "index.html"), "utf8");
    const steps = attributesOf(html, "#hood .step path", "marker-start");
    expect(steps).toHaveLength(en.hood.steps.length);
    expect(steps.flatMap((head, index) => (head ? [index + 1] : []))).toEqual([4]);
  });

  // The build refuses a page whose script draws a word its HTML does not hold (kit/build/written.ts). Its script then
  // draws what is written again: a part drawn onto what it holds would be there twice.
  test.each(PUBLISHED)("drawing $file again changes nothing of it", async (page) => {
    const html = readFileSync(join(DIST, page.file), "utf8");
    const script = await scriptOf(join(ROOT, "site", page.shell));
    expect(await written({ html, url: page.url, script })).toBe(html);
  });

  test.each(PUBLISHED)("$file follows its script from its first line, once", ({ file }) => {
    const html = readFileSync(join(DIST, file), "utf8");
    expect(html.split(`setAttribute('${SCRIPT_STATE}','coming')`)).toHaveLength(2);
  });

  // The build refuses a page that shows them before (kit/build/site.ts).
  test("each control is shown, and what answers looks alive, once the script of its page ran", () => {
    const css = readFileSync(join(DIST, sheet), "utf8");
    const all = PUBLISHED.map(({ file }) => readFileSync(join(DIST, file), "utf8"));
    const ran = all.map((html) => controlsOf(html, css, "ran"));
    expect(ran.map(({ shown }) => shown)).toEqual(ran.map(({ held }) => held));
    expect(ran.some(({ held }) => held > 0)).toBe(true);
    expect(all.some((html) => livelyOf(html, css, "ran") > 0)).toBe(true);
  });

  // A page whose script failed is left in the language of its address, or in the default one.
  test.each(allPages())(
    "the $kind page leads to itself in each language, with no script ($language)",
    (asked) => {
      const { file, url, spoken } = placeOf(asked.kind, asked.language);
      const html = readFileSync(join(DIST, file), "utf8");
      const ways = attributesOf(html, "#languages a", "href").map(
        (href) => new URL(href ?? "", url).href,
      );
      expect(ways).toEqual(LANGUAGE_CODES.map((code) => addressOfPage(asked.kind, code)));
      expect(textsOf(html, "#languages a")).toEqual(LANGUAGE_CODES.map((code) => LANGUAGES[code]));
      expect(attributesOf(html, "#languages [aria-current]", "lang")).toEqual([spoken]);
    },
  );

  // The licence of the fonts asks that it goes with them: served beside them, and linked where the site says what it is.
  test("the licence of each font is served, and the legal page links it in both languages", () => {
    for (const name of Object.values(FONT_LICENCES)) {
      expect(existsSync(join(DIST, name))).toBe(true);
      for (const language of LANGUAGE_CODES)
        expect(
          textPageOf("legal", language)
            .parts.map(({ html }) => html)
            .join(""),
        ).toContain(`href="${SITE}${name}"`);
    }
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
      const [json = ""] = textsOf(page.html, 'script[type="application/ld+json"]');
      expect(parseJson(json)).toMatchObject({
        "@type": "SoftwareApplication",
        name: "Menisk",
        operatingSystem: "macOS, Linux",
        applicationCategory: "DeveloperApplication",
        offers: { price: 0 },
        downloadUrl: INSTALL_SCRIPT,
        sameAs: SOURCE,
        url: page.canonical,
      });
    }
  });

  test("the browser's bar takes the colour of the paper of a page", async () => {
    const theme = await Bun.file(join(ROOT, "site", "theme.css")).text();
    const { light, dark } = paperOf(theme, "--paper");
    for (const { html } of pages) {
      expect(html).toContain(`content="${light}" media="(prefers-color-scheme: light)"`);
      expect(html).toContain(`content="${dark}" media="(prefers-color-scheme: dark)"`);
    }
  });

  test("only the home pages hold structured data", () => {
    const described = pages.filter(({ html }) => html.includes("application/ld+json"));
    expect(described.map(({ name }) => name)).toEqual(
      pages.filter(({ name }) => isHome(name)).map(({ name }) => name),
    );
  });

  test("every page loads the one sheet of the site", () => {
    expect(
      readdirSync(DIST, { recursive: true, encoding: "utf8" }).filter((n) => n.endsWith(".css")),
    ).toHaveLength(1);
  });

  test("the sitemap lists every page", () => {
    const map = readFileSync(join(DIST, "sitemap.xml"), "utf8");
    const listed = [...map.matchAll(/<loc>([^<]+)<\/loc>/g)].map((one) => one[1]);
    expect(listed.sort()).toEqual(
      allPages()
        .map(({ kind, language }) => addressOfPage(kind, language))
        .sort(),
    );
    expect(listed.sort()).toEqual(pages.map((page) => page.canonical).sort());
  });

  test("the page of a missing address says its words, and is not indexed", () => {
    const html = readFileSync(join(DIST, "404.html"), "utf8");
    expect(html).toContain('<meta name="robots" content="noindex">');
    const { title, lead, back } = en.lost;
    expect(textsOf(html, "title, main h1, main p, main a")).toEqual([
      `Menisk: ${title}`,
      title,
      lead,
      back,
    ]);
  });
});

describe("the measured commands", () => {
  // The share the page shows is computed from the cubes: the sides share all the memory, each by what its cubes weigh.
  test("the share of each side is its cubes' part of all the memory", () => {
    expect(MEMORY_MEASURED).toBe(memoryIn(BIG) + memoryIn(SMALL));
    expect(shareOf(BIG)).toBe(memoryIn(BIG) / MEMORY_MEASURED);
    expect(shareOf(BIG) + shareOf(SMALL)).toBeCloseTo(1);
  });

  // What the rule of the script gives (scripts/site-measures.ts), held against a figure changed by hand.
  test("the cubes are a whole of hundredths, biggest first, the big ones holding half the memory", () => {
    expect(cubesIn(MEASURED)).toBe(PARTS);
    const weights = MEASURED.map(({ memory }) => memory);
    expect(weights).toEqual([...weights].sort((a, b) => b - a));
    expect(shareOf(BIG)).toBeGreaterThanOrEqual(1 / 2);
    expect(shareOf(BIG)).toBeLessThan(1 / 2 + (MEASURED[0]?.memory ?? 0) / MEMORY_MEASURED);
  });

  // Whatever is measured next: piles of one huge command, or of commands of about the same memory.
  test("the two piles stand in the room of their pans, at one scale, and no cube on another", () => {
    const sides = [
      [BIG, SMALL],
      [[{ cubes: 1, memory: 40 }], [{ cubes: 99, memory: 0.01 }]],
      [[{ cubes: 50, memory: 1 }], [{ cubes: 50, memory: 1 }]],
    ] as const;
    for (const [big, small] of sides) {
      const piles = pilesOf(big, small);
      for (const pile of piles)
        pile.forEach((one, at) => {
          for (const other of pile.slice(at + 1)) {
            const apart = Math.max(Math.abs(one.x - other.x), Math.abs(one.y - other.y));
            expect(apart).toBeGreaterThan((one.size + other.size) / 2);
          }
        });
      const cubes = piles.flat();
      expect(cubes).toHaveLength(cubesIn(big) + cubesIn(small));
      for (const { x, y, size } of cubes) {
        expect(Math.abs(x) + size / 2).toBeLessThanOrEqual(PILE_ROOM.half);
        expect(y - size / 2).toBeGreaterThanOrEqual(-PILE_ROOM.height);
      }
      const scales = cubes.map(({ size, memory }) => size / Math.sqrt(memory));
      expect(Math.max(...scales) - Math.min(...scales)).toBeLessThan(1e-9);
    }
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
    for (const language of LANGUAGE_CODES) {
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
    for (const language of LANGUAGE_CODES) {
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

  test("the page says the cost of its two lines as they type it", () => {
    for (const language of LANGUAGE_CODES) {
      const { count, install } = wordsIn(language);
      expect(install.seeIt.outcome).toContain(` ${count(DEMO_COST_GB)} G`);
    }
  });

  // The agents are the program's: a section or a text that typed them would not follow it.
  test("no section or text types the name of an agent", () => {
    const names = AGENTS.flatMap(({ name, shortName }) => [name, shortName]);
    const typed = files
      .filter(({ name }) => /^(sections|text)\/.*\.ts$/.test(name))
      .flatMap(({ name, source }) => {
        const code = TS.transformSync(source);
        return names.filter((said) => code.includes(said)).map((said) => `${name}: ${said}`);
      });
    expect(typed).toEqual([]);
  });

  test("the jobs of the agents in a state are picked in one place", () => {
    // The job is taken destructured or read off the agent. A loop or a `flatMap` that picks by state is not read.
    const picking =
      /\.filter\([^;]*\bstate\b[^;]*\)\s*\.map\(\s*(?:\(\{ job \}\) => job|\(?(\w+)\)? => \1\.job)\s*[,)]/;
    const picks = files.filter(({ source }) => picking.test(source));
    expect(picks.map(({ name }) => name)).toEqual(["simulation.ts"]);
  });

  test("the page says the figures of the program as they are", () => {
    const { usual, direct } = HOOK_MS;
    const kept = (language: Language) => daysIn(language)(PASS_LIFE);
    const often = (language: Language) => wordsIn(language).count(SECOND / SHORTEST_PAUSE);
    const figures: Record<Language, string[]> = {
      en: [
        `on the same files for ${kept("en")}.`,
        `up to ${often("en")} times a second`,
        `${usual} to ${direct} thousandths of a second`,
      ],
      fr: [
        `sur les mêmes fichiers pendant ${kept("fr")}.`,
        `jusqu’à ${often("fr")} fois par seconde`,
        `${usual} à ${direct} millièmes de seconde`,
      ],
    };
    for (const language of LANGUAGE_CODES) {
      const said = JSON.stringify(wordsIn(language));
      for (const figure of figures[language]) expect(said, language).toContain(figure);
    }
  });

  test("the count of the commands is written in one place, never in a text", () => {
    // However a text would group its thousands.
    const written = new RegExp(
      String(COMMANDS_MEASURED)
        .split(/(?=(?:\d{3})+$)/)
        .join("[\\s,.\\u00a0\\u202f]?"),
    );
    const typed = files.filter(
      ({ name, source }) => name !== "measured.ts" && written.test(source),
    );
    expect(typed.map(({ name }) => name)).toEqual([]);
  });
});

describe("a share in words", () => {
  for (const language of LANGUAGE_CODES)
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
  for (const language of LANGUAGE_CODES)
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
      "Aucune ne tourne, aucune n’attend.",
      "Une tourne, une attend.",
      "Deux tournent, deux attendent.",
      "Vingt et une tournent, vingt et une attendent.",
    ]);
  });

  test("a frame lets pass its milliseconds as seconds, times the speed of the agents", () => {
    const lived: number[] = [];
    const simulation = {
      ...simulate({ memory: 16, cores: 10 }),
      advance: (s: number) => lived.push(s),
    };
    advanceByFrame(simulation, 500, 8);
    advanceByFrame(simulation, 1000, 14);
    expect(lived).toEqual([4, 14]);
  });

  test("says how much faster than life the agents live from a count, in each language", () => {
    const say = (language: Language) => {
      const { how, count } = wordsIn(language);
      return [3, 8].map((speed) => how.note(count(speed)));
    };
    expect(say("en")).toEqual([
      expect.stringContaining("three times faster"),
      expect.stringContaining("eight times faster"),
    ]);
    expect(say("fr")).toEqual([
      expect.stringContaining("trois fois plus vite"),
      expect.stringContaining("huit fois plus vite"),
    ]);
  });

  // The sentences the owner approved, word for word.
  test("reads in the page as these sentences", () => {
    const en = wordsIn("en");
    const fr = wordsIn("fr");
    expect(memoryTitle(fr)).toBe("Dix commandes sur cent prennent la moitié de la mémoire.");
    expect(footerNote(fr)).toBe(
      "La taille des cubes de la balance vient de 15\u00a0919 commandes mesurées, lancées par Menisk sur un Mac, et la file tourne avec le vrai code de Menisk.",
    );
    expect(memoryTitle(en)).toBe("Ten commands in a hundred take half the memory.");
    expect(footerNote(en)).toBe(
      "The size of the cubes on the balance comes from 15,919 commands measured as they ran through Menisk on one Mac, and the queue runs on Menisk’s own code.",
    );
  });
});

/** What no page has a use for: the program's reading of a command line, and what draws a whole screen of a terminal. */
const NOT_FOR_A_PAGE =
  /src\/(domain\/(command-line|options|tools|wrappers)|cli\/terminal\/(person|pipe|terminal))\.ts$/;

// A constant taken from a module that reads command lines brings the whole reading into the script of every page.
test.each(["index.html", "reading.html"])(
  "the script of %s carries only what it draws with",
  async (shell) => {
    const built = await Bun.build({
      entrypoints: [join(ROOT, "site", shell)],
      plugins: [frame, shown],
      minify: true,
      metafile: true,
      throw: true,
    });
    const carried = Object.values(built.metafile?.outputs ?? {}).flatMap(({ inputs }) =>
      Object.entries(inputs).flatMap(([name, { bytesInOutput }]) =>
        bytesInOutput > 0 ? [name] : [],
      ),
    );
    expect(carried.filter((name) => name.endsWith("src/domain/queue.ts"))).toHaveLength(1);
    expect(carried.filter((name) => NOT_FOR_A_PAGE.test(name))).toEqual([]);
  },
);
