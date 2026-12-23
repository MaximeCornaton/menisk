import { afterAll, expect, test } from "bun:test";
import { appendFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writtenLines } from "./written.ts";

const folder = mkdtempSync(join(tmpdir(), "menisk-written-"));
afterAll(() => rmSync(folder, { recursive: true }));

test("a file has no line before it exists, while it is empty, and until its first line ends", () => {
  const file = join(folder, "log");
  expect(writtenLines(file)).toEqual([]);
  for (const [text, lines] of [
    ["", []],
    ["12", []],
    ["3\n", ["123"]],
    ["45", ["123"]],
    ["6\n", ["123", "456"]],
  ] as const) {
    appendFileSync(file, text);
    expect(writtenLines(file)).toEqual([...lines]);
  }
});
