import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

// The type checker, and the lint that stands in for it, are never silenced, anywhere in the repository. Biome reads the
// code (biome.json: the plugin biome/no-type-assertion.grit takes every assertion of a type, `p!: T` and `let v!: T`;
// the rules noNonNullAssertion and noExplicitAny take `!` and `any`; the plugin biome/no-untyped-json.grit takes the
// JSON that is read anywhere but in src/domain/json.ts). A comment is no code to Biome, so the comments that mute any of
// them are read here, over every file of TypeScript of the repository.

const ROOT = join(import.meta.dir, "..");
const BIOME = join(ROOT, "node_modules", ".bin", "biome");
const TYPESCRIPT_FILES = ["*.ts", "*.tsx", "*.mts", "*.cts"];

/** What tells the type checker to look away. It reads the case of none, and the text around it is no concern. */
const CHECKER_DIRECTIVES = ["ignore", "expect-error", "nocheck"];
/** What guards the types, and the groups that hold it: a suppression of a group suppresses what it holds. */
const GUARDING_CATEGORIES = [
  "lint",
  "lint/plugin",
  "lint/style",
  "lint/suspicious",
  "lint/style/noNonNullAssertion",
  "lint/suspicious/noExplicitAny",
];

const CHECKER_MUTED = new RegExp(`@ts-(?:${CHECKER_DIRECTIVES.join("|")})`, "i");
const BIOME_MUTED = new RegExp(
  `biome-ignore[\\w-]*\\s+(?:${GUARDING_CATEGORIES.join("|")})(?=[\\s:])`,
  "i",
);

const silencedByComment = (source: string) =>
  CHECKER_MUTED.test(source) || BIOME_MUTED.test(source);

/** The files of the repository that are TypeScript: the ones git tracks or would track, and that are still there. */
const filesOfTheRepository = () =>
  Bun.spawnSync(
    ["git", "ls-files", "--cached", "--others", "--exclude-standard", "--", ...TYPESCRIPT_FILES],
    { cwd: ROOT },
  )
    .stdout.toString()
    .split("\n")
    // Git still lists a file that was deleted and not yet staged.
    .filter((file) => file && existsSync(join(ROOT, file)));

/** What flags a fixture: Biome (the code), the reading of the comments, or nothing (the fixture is fine). */
type FlaggedBy = "biome" | "comment" | "nothing";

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
/** A suppression of Biome: the family `biome-ignore`, `-all`, `-start`. */
const BIOME_HONOURS = ["ignore", "ignore-all", "ignore-start"];
const BIOME_SILENCED_BY = [
  "lint",
  "lint/plugin",
  "lint/style",
  "lint/suspicious",
  "lint/style/noNonNullAssertion",
  "lint/suspicious/noExplicitAny",
];

const BY_BIOME: Record<string, string> = {
  asserts: "export const a = x as string;",
  "asserts-through-unknown": "export const a = x as unknown as string;",
  "asserts-with-brackets": "export const a = <string>x;",
  "asserts-non-null": "export const a = x!;",
  "asserts-const-in-name": "export const a = x as constant;",
  "asserts-a-property": "export class C { p!: string }",
  "asserts-a-variable": "export let v!: string;",
  "is-any": "export const a: any = 1;",
  "parses-json": 'export const a = JSON.parse("1");',
  "reads-json": "export const a = (r: Response) => r.json();",
};

const FINE: Record<string, string> = {
  "narrows-as-const": "export const a = [1, 2] as const;",
  "renames-in-import": 'import { b as c } from "./d.ts";\nexport { c as e };',
  "maps-keys": 'export type A = { [K in keyof B as Exclude<K, "z">]: 1 };',
  "suppresses-another-rule": "// biome-ignore lint/style/useConst: why\nexport let a = 1;",
};

const flagged = (sources: Record<string, string>, by: FlaggedBy): [string, Fixture][] =>
  Object.entries(sources).map(([name, source]) => [`${name}.ts`, { source, by }]);

const FIXTURES: Record<string, Fixture> = Object.fromEntries([
  ...flagged(BY_BIOME, "biome"),
  ...flagged(FINE, "nothing"),
  ...TSC_HONOURS.flatMap((directive) =>
    Object.entries(MUTING_FORMS).map(([form, comment]): [string, Fixture] => [
      `${directive}-${form}.ts`,
      { source: under(comment(directive)), by: "comment" },
    ]),
  ),
  ...BIOME_HONOURS.flatMap((suppression) =>
    BIOME_SILENCED_BY.map((category): [string, Fixture] => [
      `${suppression}-${category.replaceAll("/", "-")}.ts`,
      {
        source: `// biome-${suppression} ${category}: why\nexport const a = 1;`,
        by: "comment",
      },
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
    const files = filesOfTheRepository();
    expect(files).toContain("tests/type-checker.test.ts");
    expect(
      files.filter((file) => silencedByComment(readFileSync(join(ROOT, file), "utf8"))),
    ).toEqual([]);
  });

  test("is silenced by no assertion, no `!`, no `any`, no raw JSON, no comment, whatever its spelling", () => {
    // Written in the folder for temporary files: the configuration of the repository reaches them by its path.
    const folder = mkdtempSync(join(tmpdir(), "menisk-fixtures-"));
    try {
      for (const [name, { source }] of Object.entries(FIXTURES))
        writeFileSync(join(folder, name), `${source}\n`);
      const run = Bun.spawnSync(
        [BIOME, "lint", folder, `--config-path=${ROOT}`, "--reporter=github"],
        { cwd: ROOT, env: { ...process.env, NO_COLOR: "1" } },
      );
      // `x as unknown as T` is two assertions: a file may be told of more than once.
      const byBiome = new Set(
        [...run.stdout.toString().matchAll(/^::error [^\n]*file=([^,]+),/gm)].map(([, file]) =>
          basename(file ?? ""),
        ),
      );
      const byComment = Object.entries(FIXTURES)
        .filter(([, { source }]) => silencedByComment(source))
        .map(([name]) => name);
      expect([...byBiome].sort()).toEqual(named("biome"));
      expect(byComment.sort()).toEqual(named("comment"));
    } finally {
      rmSync(folder, { recursive: true });
    }
  });
});
