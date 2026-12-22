import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

// The type checker is never silenced, anywhere in the repository. Three things silence it, and each has one home:
// Biome reads the code (biome.json: the plugin biome/no-type-assertion.grit takes every assertion of a type but
// `as const`, and the rule noNonNullAssertion takes `!`); a comment is no code to Biome, so the comments that mute the
// checker are read here, over every file of TypeScript of the repository.

const ROOT = join(import.meta.dir, "..");
const BIOME = join(ROOT, "node_modules", ".bin", "biome");
const TYPESCRIPT_FILES = ["*.ts", "*.tsx", "*.mts", "*.cts"];
/** The comments that tell the checker to look away: it reads them in any case (`@TS-NOCHECK` holds). */
const CHECKER_DIRECTIVES = ["ignore", "expect-error", "nocheck"];
const MUTES_THE_CHECKER = new RegExp(
  `(?://|/\\*+|^\\s*\\*)\\s*@ts-(?:${CHECKER_DIRECTIVES.join("|")})\\b`,
  "im",
);

const mutesTheChecker = (source: string) => MUTES_THE_CHECKER.test(source);

/** The files of the repository that are TypeScript: the ones git tracks or would track. */
const filesOfTheRepository = () =>
  Bun.spawnSync(
    ["git", "ls-files", "--cached", "--others", "--exclude-standard", "--", ...TYPESCRIPT_FILES],
    { cwd: ROOT },
  )
    .stdout.toString()
    .split("\n")
    .filter(Boolean);

describe("the type checker", () => {
  test("is muted by no comment of the repository", () => {
    const files = filesOfTheRepository();
    expect(files).toContain("tests/type-checker.test.ts");
    expect(files.filter((file) => mutesTheChecker(readFileSync(join(ROOT, file), "utf8")))).toEqual(
      [],
    );
  });

  test("is silenced by no assertion, no `!`, no directive, whatever its spelling", () => {
    /** A type error under a comment that mutes it. Not written whole, or this very file would be one. */
    const under = (comment: string) => `${comment}\nexport const a: string = 1;`;
    const line = (directive: string) => under(`// @ts-${directive}`);
    const block = (directive: string) => under(`/* @ts-${directive} */`);
    const starred = (directive: string) => under(`/**\n * @ts-${directive}\n */`);
    const FIXTURES = {
      "asserts.ts": "export const a = x as string;",
      "asserts-through-unknown.ts": "export const a = x as unknown as string;",
      "asserts-with-brackets.ts": "export const a = <string>x;",
      "asserts-non-null.ts": "export const a = x!;",
      "asserts-const-in-name.ts": "export const a = x as constant;",
      "ignores.ts": line("ignore"),
      "expects-an-error.ts": line("expect-error"),
      "checks-nothing-in-capitals.ts": line("NOCHECK"),
      "ignores-in-a-block.ts": block("ignore"),
      "ignores-on-a-starred-line.ts": starred("ignore"),
      "narrows-as-const.ts": "export const a = [1, 2] as const;",
      "renames-in-import.ts": 'import { b as c } from "./d.ts";\nexport { c as e };',
      "maps-keys.ts": 'export type A = { [K in keyof B as Exclude<K, "z">]: 1 };',
    };
    // Biome takes what is code; the comments are read apart, so each fixture is flagged by one and one only.
    const BY_BIOME = [
      "asserts.ts",
      "asserts-through-unknown.ts",
      "asserts-with-brackets.ts",
      "asserts-non-null.ts",
      "asserts-const-in-name.ts",
    ];
    const BY_DIRECTIVE = [
      "ignores.ts",
      "expects-an-error.ts",
      "checks-nothing-in-capitals.ts",
      "ignores-in-a-block.ts",
      "ignores-on-a-starred-line.ts",
    ];
    // Written in the folder for temporary files: the configuration of the repository reaches them by its path.
    const folder = mkdtempSync(join(tmpdir(), "menisk-fixtures-"));
    try {
      for (const [name, source] of Object.entries(FIXTURES))
        writeFileSync(join(folder, name), `${source}\n`);
      const run = Bun.spawnSync(
        [BIOME, "lint", folder, `--config-path=${ROOT}`, "--reporter=github"],
        {
          cwd: ROOT,
          env: { ...process.env, NO_COLOR: "1" },
        },
      );
      const byBiome = new Set(
        [...run.stdout.toString().matchAll(/^::error [^\n]*file=([^,]+),/gm)].map(([, file]) =>
          basename(file ?? ""),
        ),
      );
      const byDirective = Object.entries(FIXTURES)
        .filter(([, source]) => mutesTheChecker(source))
        .map(([name]) => name);
      expect([...byBiome].sort()).toEqual([...BY_BIOME].sort());
      expect(byDirective.sort()).toEqual([...BY_DIRECTIVE].sort());
    } finally {
      rmSync(folder, { recursive: true });
    }
  });
});
