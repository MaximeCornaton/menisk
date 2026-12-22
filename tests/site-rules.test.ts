import { describe, expect, test } from "bun:test";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";

// Two rules of the site are read by Biome, which parses the code: no measure in a string of code (the distances and the
// angles are theme.css's), and no animation started but through site/arrival.ts. The overrides of biome.json reach
// files by their path, so the fixtures are written in a copy of the configuration, in the folder for temporary files:
// nothing is ever written inside the repository.

const ROOT = join(import.meta.dir, "..");
const BIOME = join(ROOT, "node_modules", ".bin", "biome");
const GRIT_FOLDER = "biome";

/** What a fixture is to the rules: flagged by one of them, or fine. */
const FLAGGED = "flagged";
const FINE = "fine";

const MEASURE_FIXTURES: Record<string, [string, string]> = {
  "site/pixels.ts": [FLAGGED, 'export const a = "0 12px";'],
  "site/pixels-negative.ts": [FLAGGED, 'export const a = "-3px";'],
  "site/pixels-in-a-list.ts": [FLAGGED, 'export const a = ["0", "translate(0 8px)"];'],
  "site/percent.ts": [FLAGGED, 'export const a = "100%";'],
  "site/angle.ts": [FLAGGED, 'export const a = "rotate(90deg)";'],
  "site/em.ts": [FLAGGED, 'export const a = "1.5em";'],
  "site/rem.ts": [FLAGGED, 'export const a = "2rem";'],
  "site/viewport-height.ts": [FLAGGED, 'export const a = "10vh";'],
  "site/viewport-width.ts": [FLAGGED, 'export const a = "5vw";'],
  "site/template.ts": [FLAGGED, `export const a = (x: number) => \`\${x}px 12px\`;`],
  "site/template-on-two-lines.ts": [FLAGGED, "export const a = `top\n  3rem`;"],
  "site/zero.ts": [FINE, 'export const a = "0px";'],
  "site/token.ts": [FINE, 'export const a = "var(--space-3)";'],
  "site/number.ts": [FINE, "export const a = 12;"],
  "site/word.ts": [FINE, 'export const a = "m3px";'],
  "site/comment.ts": [FINE, "// 12px, 90deg and 100%\nexport const a = 1;"],
  "site/text/words.ts": [FINE, 'export const a = "50% of 12px";'],
  "site/build/head.ts": [FINE, 'export const a = "1200px";'],
};

const ANIMATE_FIXTURES: Record<string, [string, string]> = {
  "site/start.ts": [FLAGGED, "export const a = (e: Element) => e.animate([], 1);"],
  "site/start-optionally.ts": [FLAGGED, "export const a = (e?: Element) => e?.animate([], 1);"],
  "site/start-by-brackets.ts": [FLAGGED, 'export const a = (e: Element) => e["animate"]([], 1);'],
  "site/arrival.ts": [FINE, "export const a = (e: Element) => e.animate([], 1);"],
  "site/method.ts": [FINE, "export interface Roll { animate(a: number[], b: number): void }"],
  "site/property.ts": [FINE, "export interface Roll { animate: (a: number[]) => void }"],
  "site/helper.ts": [FINE, "declare const animate: (e: Element) => void;\nanimate(document.body);"],
  "site/comment-of-a-call.ts": [FINE, "// animate(a, b) and x.animate(c)\nexport const a = 1;"],
};

/** Every file of a folder, as a path from it. */
const filesUnder = (folder: string): string[] =>
  readdirSync(folder, { recursive: true, encoding: "utf8" });

/** The fixtures that Biome flags, linted in a copy of the real configuration and of its plugins. */
function flaggedIn(fixtures: Record<string, [string, string]>): string[] {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "menisk-site-rules-")));
  try {
    copyFileSync(join(ROOT, "biome.json"), join(folder, "biome.json"));
    mkdirSync(join(folder, GRIT_FOLDER));
    for (const name of filesUnder(join(ROOT, GRIT_FOLDER)))
      copyFileSync(join(ROOT, GRIT_FOLDER, name), join(folder, GRIT_FOLDER, name));
    for (const [name, [, source]] of Object.entries(fixtures)) {
      mkdirSync(dirname(join(folder, name)), { recursive: true });
      writeFileSync(join(folder, name), `${source}\n`);
    }
    const run = Bun.spawnSync([BIOME, "lint", "site", "--reporter=github"], {
      cwd: folder,
      env: { ...process.env, NO_COLOR: "1" },
    });
    const flagged = new Set(
      [...run.stdout.toString().matchAll(/^::error [^\n]*file=([^,]+),/gm)].map(([, file]) =>
        relative(folder, file ?? ""),
      ),
    );
    return [...flagged].sort();
  } finally {
    rmSync(folder, { recursive: true });
  }
}

const namedAs = (fixtures: Record<string, [string, string]>, kind: string) =>
  Object.entries(fixtures)
    .filter(([, [is]]) => is === kind)
    .map(([name]) => name)
    .sort();

describe("the rules of the site, read by Biome", () => {
  test("a string or a template of code names no measure, but outside the text and the build", () => {
    expect(flaggedIn(MEASURE_FIXTURES)).toEqual(namedAs(MEASURE_FIXTURES, FLAGGED));
  });

  test("an animation starts through site/arrival.ts only", () => {
    expect(flaggedIn(ANIMATE_FIXTURES)).toEqual(namedAs(ANIMATE_FIXTURES, FLAGGED));
  });
});
