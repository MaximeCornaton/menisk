import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { parseJson } from "../../src/domain/json.ts";
import { jsonAt } from "../support.ts";
import { until } from "../until.ts";
import { HAS_TERMINAL_TOOL, TestMachine } from "./machine.ts";

/** `menisk` on a machine where a program is stuck. */
const STUCK = join(import.meta.dir, "stuck-machine.ts");
const TOLD = "1 program has ended and still holds";
const ADVICE = "Started from Editor: quit it";

let machine: TestMachine;
beforeEach(() => {
  machine = new TestMachine();
});
afterEach(() => machine.stop());

const piped = (...args: string[]) =>
  machine.result(machine.start([process.execPath, "--no-env-file", STUCK, "status", ...args]));
/** The words alone, on one line, whatever their colour and the width. */
const words = (output: string) => Bun.stripANSI(output).replaceAll(/\s+/g, " ");

describe("a program that is stuck", () => {
  test("is not told to an agent, which is given no application to quit", async () => {
    const { output, code } = await piped();
    expect(code).toBe(0);
    expect(output).toContain("Small jobs");
    expect(output).not.toMatch(/Editor|has ended/);
  });

  test("is given to a script, as facts", async () => {
    const { output } = await piped("--json");
    expect(jsonAt(parseJson(output), "stuck")).toEqual({
      programs: 1,
      used: 2,
      usedComplete: true,
      apps: ["Editor"],
    });
  });

  test.skipIf(!HAS_TERMINAL_TOOL)("is told to a person", async () => {
    const child = machine.inTerminalRunning([process.execPath, "--no-env-file", STUCK, "status"]);
    const { output } = await machine.result(child);
    expect(words(output)).toContain(TOLD);
    expect(words(output)).toContain(ADVICE);
  });

  test.skipIf(!HAS_TERMINAL_TOOL)("is told on the live screen", async () => {
    const child = machine.onScreen(["status", "--live"], { program: STUCK });
    let output = "";
    const reading = (async () => {
      const decoder = new TextDecoder();
      for await (const chunk of child.stdout) output += decoder.decode(chunk);
    })();
    await until(() => words(output).includes(ADVICE));
    child.stdin.write("q");
    child.stdin.flush();
    await reading;
    expect(words(output)).toContain(TOLD);
  });
});
