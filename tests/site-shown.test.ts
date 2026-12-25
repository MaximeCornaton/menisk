import { expect, test } from "bun:test";
import { version } from "../package.json";
import { programShows } from "../site/build/shown.ts";

test("the page shows what the program prints", () => {
  const { install, statusColumns } = programShows();
  // The beginning of the output, and that there is more: nothing that a narrow window has to set out.
  expect(install).toEqual([
    `menisk ${version} (darwin arm64, checksum verified) is in ~/.local/bin`,
    "Added the Menisk hook to 1 coding agent.",
    "…",
  ]);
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
