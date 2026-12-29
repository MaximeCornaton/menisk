import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { parseJson } from "../../src/domain/json.ts";
import { jsonAt } from "../support.ts";
import { HAS_TERMINAL_TOOL, MAIN, TestMachine } from "./machine.ts";

const LENDS_MARK = join(import.meta.dir, "lends-mark.ts");

let machine: TestMachine;
beforeEach(() => {
  machine = new TestMachine();
});
afterEach(() => machine.stop());

const hasQueue = () => existsSync(join(machine.home, ".menisk", "queue.db"));

/** `menisk` on a system that lends memory, or one that kills, without a terminal or at one. */
async function asked(args: string[], { lends = true, person = false } = {}) {
  const program = [process.execPath, "--preload", LENDS_MARK, MAIN, ...args];
  const env = { LENDS_MEMORY: lends ? "yes" : "no" };
  const child = person ? machine.inTerminalRunning(program, env) : machine.start(program, { env });
  // A terminal is given colours, which are no part of what is said.
  const { output, ...ended } = await machine.result(child);
  return { ...ended, output: Bun.stripANSI(output) };
}

/** The line of a mode, however a figure is set apart from its unit: at a terminal or not. */
const FULL = /full \(chosen [^)]+ ago\): large jobs may book [\d.]+ ?GB/;

describe("without a terminal, as an agent runs it", () => {
  test.each(["full", "balanced"])("menisk mode %s is refused and sets nothing", async (word) => {
    const { errors, code } = await asked(["mode", word]);
    expect([errors, code]).toEqual([
      "menisk: the mode is set at a terminal (see menisk mode --help)\n",
      2,
    ]);
    expect(hasQueue()).toBe(false);
  });

  test("menisk mode tells the mode", async () => {
    const { output, code } = await asked(["mode"]);
    expect(code).toBe(0);
    expect(output).toMatch(/^balanced: large jobs may book [\d.]+GB\n$/);
  });

  test("a word that is no mode is refused", async () => {
    const { errors, code } = await asked(["mode", "turbo"]);
    expect([errors, code]).toEqual([
      "menisk: mode takes balanced or full, or nothing (see menisk mode --help)\n",
      2,
    ]);
  });
});

describe.skipIf(!HAS_TERMINAL_TOOL)("at a terminal", () => {
  test("sets full, which menisk mode and status then say, and balanced again", async () => {
    const set = await asked(["mode", "full"], { person: true });
    expect([set.code, set.output]).toEqual([
      0,
      expect.stringMatching(/full: large jobs may book [\d.]+ ?GB/),
    ]);
    expect(hasQueue()).toBe(true);
    for (const args of [["mode"], ["status"]]) expect((await asked(args)).output).toMatch(FULL);
    const json = parseJson((await asked(["status", "--json"])).output);
    expect(jsonAt(json, "mode", "name")).toBe("full");
    expect(jsonAt(json, "mode", "age")).toBeGreaterThanOrEqual(0);

    expect((await asked(["mode", "balanced"], { person: true })).code).toBe(0);
    expect((await asked(["status"])).output).not.toContain("large jobs may book");
    expect(jsonAt(parseJson((await asked(["status", "--json"])).output), "mode")).toBeUndefined();
  });

  test("is refused full on a system that kills, which keeps no queue for it", async () => {
    const { output, code } = await asked(["mode", "full"], { lends: false, person: true });
    expect(code).toBe(2);
    expect(output).toContain("here it stays balanced");
    expect(hasQueue()).toBe(false);
  });

  test("a full kept on a system that lends counts as balanced on one that kills", async () => {
    await asked(["mode", "full"], { person: true });
    expect((await asked(["mode"], { lends: false })).output).toStartWith("balanced: ");
    expect((await asked(["status"], { lends: false })).output).not.toContain("full");
  });
});
