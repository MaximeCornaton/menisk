import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseJson } from "../src/domain/json.ts";
import { jsonAt, keysAt, lintInCopy } from "./support.ts";

// The type checker, and the lint that stands in for it, are never silenced, anywhere in the repository. Biome reads the
// code (biome.json: the plugin biome/no-type-assertion.grit takes every assertion of a type, `p!: T` and `let v!: T`;
// the rules noNonNullAssertion and noExplicitAny take `!` and `any`; the plugin biome/no-untyped-json.grit takes the
// JSON that is read anywhere but in src/domain/json.ts). A comment is no code to Biome, so the comments that mute any of
// them are read here, over every file of TypeScript of the repository.

const ROOT = join(import.meta.dir, "..");
const TYPESCRIPT_FILES = ["*.ts", "*.tsx", "*.mts", "*.cts"];

/** What tells the type checker to look away. It reads the case of none, and the text around it is no concern. */
const CHECKER_DIRECTIVES = ["ignore", "expect-error", "nocheck"];
/** What guards the types, and the groups that hold it: a suppression of a group suppresses what it holds. */
const GUARDING_CATEGORIES = [
  "lint",
  "lint/plugin(?:/[\\w-]+)?",
  "lint/style",
  "lint/suspicious",
  "lint/style/noNonNullAssertion",
  "lint/suspicious/noExplicitAny",
];

const CHECKER_MUTED = new RegExp(`@ts-(?:${CHECKER_DIRECTIVES.join("|")})`, "i");
const BIOME_MUTED = new RegExp(
  `biome-ignore[\\w-]*\\s+(?:${GUARDING_CATEGORIES.join("|")})(?=[\\s:(]|$)`,
  "i",
);

const silencedByComment = (source: string) =>
  CHECKER_MUTED.test(source) || BIOME_MUTED.test(source);

/** The files the repository holds that match these patterns: tracked or would be, and still there. */
const filesOfTheRepository = (patterns: string[]) =>
  Bun.spawnSync(
    ["git", "ls-files", "--cached", "--others", "--exclude-standard", "--", ...patterns],
    {
      cwd: ROOT,
    },
  )
    .stdout.toString()
    .split("\n")
    // Git still lists a file that was deleted and not yet staged.
    .filter((file) => file && existsSync(join(ROOT, file)));

/** Every spelling of a Biome configuration, at any depth: a nested one with `linter.enabled: false` mutes the rules. */
const BIOME_CONFIGS = ["biome.json", "biome.jsonc", ".biome.json*"].map(
  (name) => `:(glob)**/${name}`,
);

/**
 * What flags a fixture: Biome (a violation in the code), the reading of the comments of a violation that a suppression
 * hides from Biome (`suppressed`) or of a directive of the checker, or nothing (the fixture is fine).
 */
type FlaggedBy = "biome" | "suppressed" | "directive" | "nothing";

interface Fixture {
  source: string;
  by: FlaggedBy;
}

/**
 * A type error under a comment that mutes it. The comments are made of pieces, never written whole, or this very file
 * would be one.
 */
const under = (comment: string) => `${comment}\nexport const a: string = 1;`;
const MUTING_FORMS: Record<string, (directive: string) => string> = {
  "in-a-line": (directive) => `// @ts-${directive}`,
  "in-capitals": (directive) => `// @ts-${directive.toUpperCase()}`,
  "in-a-block": (directive) => `/* @ts-${directive} */`,
  "on-a-starred-line": (directive) => `/**\n * @ts-${directive}\n */`,
  "on-a-later-line": (directive) => `/* note\n   @ts-${directive} */`,
  "with-more-letters": (directive) => `// @ts-${directive}ed`,
  "after-letters": (directive) => `// so@ts-${directive}`,
};

/**
 * What the tools honour, written apart from the rules above: a rule that loses one of them is caught by its fixture, as
 * a list that both made the rule and the fixtures would lose the fixture with it.
 */
const TSC_HONOURS = ["ignore", "expect-error", "nocheck"];
/** What each suppression silences, with a real violation of it: Biome says whether the comment is honoured. */
const ASSERTION = "export const a = x as string;";
const NON_NULL = "export const a = x!;";
const ANY = "export const a: any = 1;";
const RAW_JSON = 'export const a = JSON.parse("1");';
const BIOME_SILENCED_BY: Record<string, string> = {
  lint: ASSERTION,
  "lint/plugin": ASSERTION,
  "lint/plugin/no-type-assertion": ASSERTION,
  "lint/plugin/no-untyped-json": RAW_JSON,
  "lint/plugin(no-type-assertion)": ASSERTION,
  "lint/style": NON_NULL,
  "lint/suspicious": ANY,
  "lint/style/noNonNullAssertion": NON_NULL,
  "lint/suspicious/noExplicitAny": ANY,
};
/** A suppression of Biome, round a violation: the pair `-start` and `-end` holds it between them. */
const SUPPRESSIONS: Record<string, (category: string, violation: string) => string> = {
  ignore: (category, violation) => `// biome-ignore ${category}: why\n${violation}`,
  "ignore-all": (category, violation) => `// biome-ignore-all ${category}: why\n${violation}`,
  "ignore-start": (category, violation) =>
    `// biome-ignore-start ${category}: why\n${violation}\n// biome-ignore-end ${category}: why`,
};

const BY_BIOME: Record<string, string> = {
  asserts: "export const a = x as string;",
  "asserts-through-unknown": "export const a = x as unknown as string;",
  "asserts-with-brackets": "export const a = <string>x;",
  "asserts-non-null": "export const a = x!;",
  "asserts-const-in-name": "export const a = x as constant;",
  "asserts-a-property": "export class C { p!: string }",
  "asserts-a-variable": "export let v!: string;",
  "is-any": ANY,
  "parses-json": RAW_JSON,
  "parses-json-optionally": 'export const a = JSON?.parse("1");',
  "parses-json-by-brackets": 'export const a = JSON["parse"]("1");',
  "parses-json-through-the-global": 'export const a = globalThis.JSON.parse("1");',
  "destructures-json": "export const { parse } = JSON;",
  "aliases-json": "export const J = JSON;",
  "aliases-the-parser": "export const p = JSON.parse;",
  "parses-json-after-a-comma": 'export const a = (0, JSON).parse("1");',
  "parses-json-from-a-list": 'export const a = [JSON][0]?.parse("1");',
  "parses-json-from-an-object": 'export const a = ({ j: JSON }).j.parse("1");',
  "parses-json-through-the-global-by-brackets": 'export const a = globalThis["JSON"].parse("1");',
  "reads-json": "export const a = (r: Response) => r.json();",
  "reads-json-optionally": "export const a = (r?: Response) => r?.json();",
  "reads-json-by-brackets": 'export const a = (r: Response) => r["json"]();',
  "tells-a-list": "export const a = (x: unknown) => Array.isArray(x);",
  "tells-a-list-optionally": "export const a = (x: unknown) => Array?.isArray(x);",
  "tells-a-list-by-brackets": 'export const a = (x: unknown) => Array["isArray"](x);',
  "tells-a-list-by-destructuring":
    "const { isArray } = Array;\nexport const a = (x: unknown) => isArray(x);",
  "tells-a-list-by-renaming":
    "const { isArray: is } = Array;\nexport const a = (x: unknown) => is(x);",
  "tells-a-list-through-the-global":
    "export const a = (x: unknown) => globalThis.Array.isArray(x);",
  "tells-a-list-by-another-object":
    "export const a = (o: { isArray: (x: unknown) => boolean }, x: unknown) => o.isArray(x);",
  "reads-json-by-a-call-with-optional-call":
    "export const a = (r: { json?: () => unknown }) => r.json?.();",
};

const FINE: Record<string, string> = {
  "narrows-as-const": "export const a = [1, 2] as const;",
  "renames-in-import": 'import { b as c } from "./d.ts";\nexport { c as e };',
  "maps-keys": 'export type A = { [K in keyof B as Exclude<K, "z">]: 1 };',
  "suppresses-another-rule": "// biome-ignore lint/style/useConst: why\nexport let a = 1;",
  "reads-a-property-called-json": "export const a = (report: { json: unknown }) => report.json;",
  "destructures-a-property-called-json": "export const a = ({ json }: { json: unknown }) => json;",
  "writes-json-optionally": "export const a = JSON?.stringify(1);",
  "writes-json": "export const a = JSON.stringify({ a: [1] }, null, 2);",
  "writes-json-and-reads-it-by-parseJson": 'export const a = JSON.stringify(parseJson("1"));',
};

const flagged = (sources: Record<string, string>, by: FlaggedBy): [string, Fixture][] =>
  Object.entries(sources).map(([name, source]) => [`${name}.ts`, { source, by }]);

const FIXTURES: Record<string, Fixture> = Object.fromEntries([
  ...flagged(BY_BIOME, "biome"),
  ...flagged(FINE, "nothing"),
  ...TSC_HONOURS.flatMap((directive) =>
    Object.entries(MUTING_FORMS).map(([form, comment]): [string, Fixture] => [
      `${directive}-${form}.ts`,
      { source: under(comment(directive)), by: "directive" },
    ]),
  ),
  ...Object.entries(SUPPRESSIONS).flatMap(([suppression, written]) =>
    Object.entries(BIOME_SILENCED_BY)
      // Biome does not honour a range over the whole of `lint`: there is nothing to write about it.
      .filter(([category]) => !(suppression === "ignore-start" && category === "lint"))
      .map(([category, violation]): [string, Fixture] => [
        `${suppression}-${category.replace(/\W+/g, "-")}.ts`,
        { source: written(category, violation), by: "suppressed" },
      ]),
  ),
]);

const named = (by: FlaggedBy) =>
  Object.entries(FIXTURES)
    .filter(([, fixture]) => fixture.by === by)
    .map(([name]) => name)
    .sort();

describe("the type checker", () => {
  test("is muted by no comment of the repository", () => {
    const files = filesOfTheRepository(TYPESCRIPT_FILES);
    expect(files).toContain("tests/type-checker.test.ts");
    expect(
      files.filter((file) => silencedByComment(readFileSync(join(ROOT, file), "utf8"))),
    ).toEqual([]);
  });

  test("is silenced by no assertion, no `!`, no `any`, no raw JSON, no comment, whatever its spelling", () => {
    // `x as unknown as T` is two assertions: a file may be told of more than once.
    const byBiome = new Set(
      lintInCopy(
        Object.fromEntries(Object.entries(FIXTURES).map(([name, { source }]) => [name, source])),
      ).map(({ file }) => file),
    );
    const byComment = Object.entries(FIXTURES)
      .filter(([, { source }]) => silencedByComment(source))
      .map(([name]) => name);
    expect([...byBiome].sort()).toEqual(named("biome"));
    expect(byComment.sort()).toEqual([...named("suppressed"), ...named("directive")].sort());
    // Biome is the oracle: where a violation is, it is silent exactly when the reading of the comments flags it.
    for (const name of [...named("biome"), ...named("suppressed")]) {
      const source = FIXTURES[name]?.source ?? "";
      expect([name, byBiome.has(name)]).toEqual([name, !silencedByComment(source)]);
    }
  });

  test("is guarded by one Biome configuration: the root one, and no other at any depth", () => {
    expect(filesOfTheRepository(BIOME_CONFIGS)).toEqual(["biome.json"]);
  });

  test("is guarded by a configuration that turns nothing off: one exemption, in src/domain/json.ts, and the rules of the site", () => {
    const config = parseJson(readFileSync(join(ROOT, "biome.json"), "utf8"));
    expect(jsonAt(config, "linter", "enabled")).toBe(true);
    expect(jsonAt(config, "linter", "rules", "style", "noNonNullAssertion")).toBe("error");
    expect(jsonAt(config, "linter", "rules", "suspicious", "noExplicitAny")).toBe("error");
    expect(jsonAt(config, "plugins")).toEqual(["./biome/no-type-assertion.grit"]);
    // The overrides are the home of `parseJson` and `isList`, which read what a library tells as `any`, and the rules
    // of the site (tests/site-rules.test.ts): no measure and no font size in code, and no animation but through kit/arrival.ts;
    // and the rules of the end of the program (tests/exit-rules.test.ts) and of its answer (tests/answer-rules.test.ts),
    // over src; and the ones on how a test is written (tests/test-rules.test.ts).
    expect(jsonAt(config, "overrides")).toEqual([
      { includes: ["**", "!src/domain/json.ts"], plugins: ["./biome/no-untyped-json.grit"] },
      {
        includes: ["src/**"],
        plugins: [
          "./biome/no-loose-process.grit",
          "./biome/no-exit-prototype.grit",
          "./biome/no-escaped-identifier.grit",
        ],
      },
      { includes: ["src/**", "!src/cli/end-with.ts"], plugins: ["./biome/no-exit-place.grit"] },
      {
        includes: [
          "src/**",
          "!src/cli/answer.ts",
          "!src/cli/messages.ts",
          "!src/cli/terminal/writer.ts",
        ],
        plugins: ["./biome/no-own-answer.grit"],
      },
      {
        includes: ["site/**"],
        plugins: ["./biome/no-measure-literal.grit", "./biome/no-font-size.grit"],
      },
      { includes: ["site/**", "!site/kit/arrival.ts"], plugins: ["./biome/no-animate-call.grit"] },
      {
        includes: ["tests/**"],
        plugins: [
          "./biome/no-own-limit.grit",
          "./biome/no-own-start.grit",
          "./biome/no-own-terminal.grit",
          "./biome/no-raced-limit.grit",
        ],
      },
      { includes: ["tests/**", "!tests/cost.ts"], plugins: ["./biome/no-timed-limit.grit"] },
    ]);
    // The files are all of them but the built site and the prose.
    expect(jsonAt(config, "files", "includes")).toEqual(["**", "!**/dist", "!**/*.md"]);
    expect(keysAt(config).sort()).toEqual(
      ["files", "formatter", "javascript", "linter", "overrides", "plugins"].sort(),
    );
    expect(keysAt(config, "linter").sort()).toEqual(["enabled", "rules"]);
  });
});
