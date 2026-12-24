import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { releasedAs, releasesTouched, sectionsOf } from "../scripts/changelog.ts";

const CHANGELOG = "# Changelog\n\nWords.\n\n## Unreleased\n\n- New.\n\n## v1.2.3\n\n- Old.\n";

describe("the changelog", () => {
  test("the one of the repository is read, and its releases have notes", () => {
    const sections = sectionsOf(readFileSync(join(import.meta.dir, "../CHANGELOG.md"), "utf8"));
    expect([...sections.keys()]).toContain("v0.9.0");
    expect([...sections].filter(([, notes]) => notes === "")).toEqual([]);
  });

  test("a title is there once", () => {
    expect(() => sectionsOf(`${CHANGELOG}\n## v1.2.3\n`)).toThrow('two sections "v1.2.3"');
  });

  test("a release gives its version to the unreleased notes, and to nothing else", () => {
    expect(releasedAs("1.3.0", CHANGELOG)).toBe(CHANGELOG.replace("Unreleased", "v1.3.0"));
  });

  test.each([
    ["with no unreleased section", CHANGELOG.replace("Unreleased", "v1.3.0")],
    ["with an empty one", CHANGELOG.replace("- New.\n", "")],
  ])("%s, there is nothing to release", (_, changelog) => {
    expect(() => releasedAs("1.4.0", changelog)).toThrow("no note");
  });

  test("a release, a new note and an edited one touch no released section", () => {
    expect(releasesTouched(CHANGELOG, releasedAs("1.3.0", CHANGELOG))).toEqual([]);
    expect(releasesTouched(CHANGELOG, CHANGELOG.replace("- New.", "- Other.\n- More."))).toEqual(
      [],
    );
  });

  test.each([
    ["added to", CHANGELOG.replace("- Old.", "- Old.\n- Late.")],
    ["edited", CHANGELOG.replace("- Old.", "- Changed.")],
    ["removed", CHANGELOG.slice(0, CHANGELOG.indexOf("## v1.2.3"))],
  ])("a released section that is %s is told", (_, changed) => {
    expect(releasesTouched(CHANGELOG, changed)).toEqual(["v1.2.3"]);
  });
});
