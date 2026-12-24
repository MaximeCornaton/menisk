import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { version } from "../package.json";
import { CHANGELOG } from "../scripts/changelog.ts";
import { releasedFiles, versionsShown } from "../scripts/release-files.ts";

const ROOT = join(import.meta.dir, "..");
const inRepository = (file: string) => readFileSync(join(ROOT, file), "utf8");
/** What a person reads: a version of the program in one of them grows old, unless the release writes it. */
const PAGES = ["*.md", "docs/*.md", "site/*.html", "site/{sections,text}/**/*.ts"].map(
  (path) => new Bun.Glob(path),
);
const SAID = /\bmenisk v?\d+\.\d+\.\d+/gi;

const FILES: Record<string, string> = {
  "package.json":
    '{\n  "name": "menisk",\n  "version": "1.2.3",\n  "other": { "version": "9.9.9" }\n}\n',
  "README.md":
    "Since 1.2.3.\n\n    menisk 1.2.3 (darwin arm64, checksum verified) is in ~/.local/bin\n",
  "CHANGELOG.md": "# Changelog\n\n## Unreleased\n\n- New.\n\n## v1.2.3\n\n- Old.\n",
};
const reading =
  (changed: Record<string, string> = {}) =>
  (file: string) =>
    ({ ...FILES, ...changed })[file] ?? "";

describe("the version", () => {
  test("every file that shows it shows the one of package.json", () => {
    const said = versionsShown(inRepository);
    expect([...said.keys()]).toContain("README.md");
    expect([...said.values()]).toEqual([...said.values()].map(() => version));
  });

  test("no other page holds one", () => {
    const pages = PAGES.map((glob) => [...glob.scanSync(ROOT)]);
    for (const files of pages) expect(files).not.toEqual([]);
    const written = versionsShown(inRepository);
    const holding = pages
      .flat()
      // The versions of the changelog are those of the past, and stay.
      .filter((file) => file !== CHANGELOG)
      .flatMap((file) => (inRepository(file).match(SAID) ?? []).map(() => file));
    expect(holding).toEqual([...written.keys()].filter((file) => file !== "package.json"));
  });
});

describe("a release", () => {
  test("writes the version where it is shown, and its title in the changelog", () => {
    expect(releasedFiles(reading(), "1.3.0")).toEqual(
      new Map([
        ["package.json", FILES["package.json"]?.replace("1.2.3", "1.3.0")],
        ["README.md", FILES["README.md"]?.replace("menisk 1.2.3", "menisk 1.3.0")],
        ["CHANGELOG.md", FILES["CHANGELOG.md"]?.replace("Unreleased", "v1.3.0")],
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
    ["no longer shows the version", "menisk\n", 0],
    ["shows it twice", `${FILES["README.md"]}${FILES["README.md"]}`, 2],
  ])("is refused when the README %s", (_, readme, times) => {
    expect(() => releasedFiles(reading({ "README.md": readme }), "1.3.0")).toThrow(
      `README.md shows the version ${times} times`,
    );
  });
});
