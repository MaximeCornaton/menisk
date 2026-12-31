import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import {
  findsProgramToRun,
  processorTimeOf,
  startProgram,
} from "../../src/adapters/start-program.ts";
import type { Environment } from "../../src/domain/workers.ts";

const NAME = "marker";
let folder = "";
beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), "menisk-start-"));
});
afterAll(() => rmSync(folder, { recursive: true, force: true }));

const start = (command: string[], env: Environment = {}) =>
  startProgram(folder, command, env, ["ignore", "ignore", "ignore"]);

test.each([
  [4_200_999n, 4200],
  [999n, 0],
])("reads %p microseconds of processor as %p milliseconds", (total, milliseconds) => {
  expect(processorTimeOf({ resourceUsage: () => ({ cpuTime: { total } }) })).toBe(milliseconds);
});

test("tells no processor time, never 0, where the runtime tells none", () => {
  expect(processorTimeOf({ resourceUsage: () => undefined })).toBeUndefined();
});

test("a call that is wrong is a bug, thrown with its stack, and never the failure of a command", () => {
  expect(() => start([])).toThrow();
  const withNul = `a${String.fromCharCode(0)}b`;
  expect(() => start(["/bin/echo", withNul])).toThrow();
});

test("with no path, a file of that name in the folder of the command is not the program", () => {
  writeFileSync(join(folder, NAME), "#!/bin/sh\n", { mode: 0o755 });
  expect(start([NAME])).toMatchObject({ failure: { ending: "notFound" } });
});

test("an entry of the path that is not absolute is one of the folder of the command", () => {
  mkdirSync(join(folder, "tools"));
  writeFileSync(join(folder, "tools", NAME), "", { mode: 0o644 });
  expect(start([NAME], { PATH: "tools" })).toMatchObject({
    failure: { ending: "notExecutable", said: expect.stringContaining("(EACCES)") },
  });
});

test("the system says why, whatever file of that name stands earlier in the path", () => {
  const [shut, open] = ["shut", "open"].map((name) => join(folder, name));
  for (const [path = "", mode] of [
    [shut, 0o644],
    [open, 0o755],
  ] as const) {
    mkdirSync(path);
    writeFileSync(join(path, NAME), "#!/bin/sh\n", { mode });
  }
  // More than macOS and Linux take for the arguments of a program.
  const tooLong = "x".repeat(8 * 1024 ** 2);
  const PATH = [shut, open].join(delimiter);
  expect(start([NAME, tooLong], { PATH })).toMatchObject({
    failure: { ending: "notExecutable", said: expect.stringContaining("(E2BIG)") },
  });
});

// `nice` is put in front of what these find: a folder, or a program of the system missed with no path, would be said
// by `nice` or would run at Menisk's own priority.
test("a path that leads to a folder is no program to run", () => {
  mkdirSync(join(folder, "a-folder"));
  expect(findsProgramToRun("./a-folder", folder, {})).toBe(false);
});

test("with no path at all, the programs of the system are found; an empty one is the folder of the command", () => {
  for (const name of ["sh", "env"]) expect(findsProgramToRun(name, folder, {})).toBe(true);
  expect(findsProgramToRun("sh", folder, { PATH: "" })).toBe(false);
});
