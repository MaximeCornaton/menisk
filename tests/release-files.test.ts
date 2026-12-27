import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { version } from "../package.json";
import { CHANGELOG } from "../scripts/changelog.ts";
import { releasedFiles, versionShown } from "../scripts/release-files.ts";

const ROOT = join(import.meta.dir, "..");
const inRepository = (file: string) => readFileSync(join(ROOT, file), "utf8");
/** What a person reads: a version of the program in one of them grows old, unless the release writes it. */
const PAGES = ["*.md", "docs/*.md", "site/*.{html,md}", "site/{sections,text}/**/*.ts"].map(
  (path) => new Bun.Glob(path),
);
const SAID = /\bmenisk v?\d+\.\d+\.\d+/gi;

const PACKAGE =
  '{\n  "name": "menisk",\n  "version": "1.2.3",\n  "other": { "version": "9.9.9" }\n}\n';
const NOTES = "# Changelog\n\n## Unreleased\n\n- New.\n\n## v1.2.3\n\n- Old.\n";
/** A repository with that package.json. */
const reading = (manifest = PACKAGE) => {
  const files = new Map([
    ["package.json", manifest],
    [CHANGELOG, NOTES],
  ]);
  return (file: string) => files.get(file) ?? "";
};

describe("the version", () => {
  test("is read in package.json", () => {
    expect(versionShown(inRepository)).toBe(version);
  });

  test("no page holds one", () => {
    const pages = PAGES.map((glob) => [...glob.scanSync(ROOT)]);
    for (const files of pages) expect(files).not.toEqual([]);
    const holding = pages
      .flat()
      // The versions of the changelog are those of the past, and stay.
      .filter((file) => file !== CHANGELOG)
      .filter((file) => inRepository(file).match(SAID));
    expect(holding).toEqual([]);
  });
});

describe("a release", () => {
  test("writes the version in package.json, and its title in the changelog", () => {
    expect(releasedFiles(reading(), "1.3.0")).toEqual(
      new Map([
        ["package.json", PACKAGE.replace("1.2.3", "1.3.0")],
        [CHANGELOG, NOTES.replace("Unreleased", "v1.3.0")],
      ]),
    );
  });

  test.each(["", "next", "v1.3.0", " 1.3.0", "1.3.0 ", " v1.3.0", "\n1.3.0"])(
    "%p is not a version",
    (next) => {
      expect(() => releasedFiles(reading(), next)).toThrow("is not a version");
    },
  );

  test.each(["1.2.3", "1.2.2", "1.2.3-rc.1"])("%p is not the next one", (next) => {
    expect(() => releasedFiles(reading(), next)).toThrow("is not after 1.2.3");
  });

  test.each([
    ["no longer shows the version", "{}\n", 0],
    ["shows it twice", PACKAGE + PACKAGE, 2],
  ])("is refused when package.json %s", (_, manifest, times) => {
    expect(() => releasedFiles(reading(manifest), "1.3.0")).toThrow(
      `package.json shows the version ${times} times`,
    );
  });
});
