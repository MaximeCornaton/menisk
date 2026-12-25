import { expect, test } from "bun:test";
import { version } from "../package.json";
import { programShows } from "../site/build/shown.ts";

test("the page shows what the program prints, of no machine but the one of its sample", () => {
  const { install, statusColumns } = programShows();
  expect(install[0]).toBe(`menisk ${version} (darwin arm64, checksum verified) is in ~/.local/bin`);
  const text = install.join("\n");
  expect(text).toContain("Added the Menisk hook to 1 coding agent.");
  expect(text).toContain("~/.claude/settings.json");
  expect(text).toContain("~/.local/bin/menisk status");
  expect(text).not.toContain("/Users/");
  // Nothing cut: a link of the sample is one to type.
  expect(text).not.toContain("…");
  expect(statusColumns.map(({ head }) => head)).toEqual([
    "STATE",
    "TIME",
    "MEMORY",
    "PROJECT",
    "SESSION",
    "COMMAND",
  ]);
  expect(statusColumns.filter(({ spare }) => spare).map(({ head }) => head)).toEqual([
    "MEMORY",
    "PROJECT",
    "SESSION",
  ]);
});
