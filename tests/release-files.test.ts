import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { version } from "../package.json";
import { releasedFiles, versionsSaid } from "../scripts/release-files.ts";

const ROOT = join(import.meta.dir, "..");
const inRepository = (file: string) => readFileSync(join(ROOT, file), "utf8");
/** Pages for a person: a version of the program written in one of them grows old, unless the release writes it. */
const PAGES = ["README.md", "docs/*.md", "site/text/**/*.ts"].map((path) => new Bun.Glob(path));
const SAID = /\bmenisk v?\d+\.\d+\.\d+/g;

const FILES: Record<string, string> = {
  "package.json":
    '{\n  "name": "menisk",\n  "version": "1.2.3",\n  "other": { "version": "9.9.9" }\n}\n',
  "README.md": "    menisk 1.2.3 (darwin arm64, checksum verified) is in ~/.local/bin\n",
  "CHANGELOG.md":
    "# Changelog\n\n## Unreleased\n\n- New.\n\n## v1.2.3\n\n- Old, Unreleased then.\n",
};
const reading = (changed: Record<string, string> = {}) => {
  const files = { ...FILES, ...changed };
  return (file: string) => files[file] ?? "";
};

describe("the version", () => {
  test("every file that says it says the one of package.json", () => {
    const said = versionsSaid(inRepository);
    expect([...said.keys()]).toContain("README.md");
    expect([...said.values()]).toEqual([...said.values()].map(() => version));
  });

  test("no page says a version that the release does not write", () => {
    const said = versionsSaid(inRepository);
    const pages = PAGES.flatMap((glob) => [...glob.scanSync(ROOT)]).map((file) => ({
      file,
      versions: inRepository(file).match(SAID)?.length ?? 0,
    }));
    for (const glob of PAGES) expect(pages.some(({ file }) => glob.match(file))).toBe(true);
    expect(pages.filter(({ versions }) => versions > 0)).toEqual(
      pages.filter(({ file }) => said.has(file)).map(({ file }) => ({ file, versions: 1 })),
    );
  });
});

describe("a release", () => {
  test("writes the version in each file, and gives the changelog of the next release its title", () => {
    const files = releasedFiles(reading(), "1.3.0");
    expect(versionsSaid((file) => files.get(file) ?? "")).toEqual(
      new Map([
        ["package.json", "1.3.0"],
        ["README.md", "1.3.0"],
      ]),
    );
    expect(files.get("package.json")).toContain('"other": { "version": "9.9.9" }');
    expect(files.get("CHANGELOG.md")).toBe(
      "# Changelog\n\n## v1.3.0\n\n- New.\n\n## v1.2.3\n\n- Old, Unreleased then.\n",
    );
  });

  test.each(["", "next", "v1.3.0", "1.2.3", "1.2.2"])("refuses %p", (next) => {
    expect(() => releasedFiles(reading(), next)).toThrow();
  });

  test.each([
    ["a changelog with nothing to release", { "CHANGELOG.md": "# Changelog\n\n## v1.2.3\n" }],
    ["a README that no longer shows the version", { "README.md": "menisk\n" }],
    ["a README that shows it twice", { "README.md": `${FILES["README.md"]}${FILES["README.md"]}` }],
  ])("refuses %s", (_, changed) => {
    expect(() => releasedFiles(reading(changed), "1.3.0")).toThrow("expected one match");
  });
});
