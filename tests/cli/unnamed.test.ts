import { afterEach, beforeEach, expect, test } from "bun:test";
import { join } from "node:path";
import { EXIT_CODES } from "../../src/domain/exit-codes.ts";
import { until } from "../until.ts";
import { fromSources, TestMachine } from "./machine.ts";

// The real program on a system that names no process: it cannot tell what runs inside what, so no command waits.

const UNNAMED = join(import.meta.dir, "unnamed.ts");
const BOOT = "Linux does not tell its boot (EACCES)";
const BESIDE = `menisk: ${BOOT}, so the command runs beside the queue`;

let machine: TestMachine;
beforeEach(() => {
  machine = new TestMachine();
});
afterEach(() => machine.stop());

const unnamed = (...args: string[]) => [...fromSources(UNNAMED), ...args];

/** What a program did, once it has ended: one that waits for ever fails the test. */
async function ended(child: ReturnType<TestMachine["start"]>) {
  await until(() => child.exitCode !== null);
  const { output, errors, code } = await machine.result(child);
  return { output, code, said: errors.split("\n").filter((line) => line !== "") };
}

test("a command runs, and answers with its own code", async () => {
  const run = machine.start(unnamed("run", "--", "/bin/sh", "-c", "echo ran; exit 3"));
  const { output, code, said } = await ended(run);
  expect({ output, code }).toEqual({ output: "ran\n", code: 3 });
  expect(said).toContain(BESIDE);
});

test("a command inside a command starts too: no place is held that it would wait for", async () => {
  const inner = unnamed("run", "--", "/bin/echo", "nested");
  const script = inner.map((word) => `'${word}'`).join(" ");
  const run = machine.start(unnamed("run", "--", "/bin/sh", "-c", script));
  const { output, code } = await ended(run);
  expect({ output, code }).toEqual({ output: "nested\n", code: 0 });
});

test("a time limit still stops a command", async () => {
  const run = machine.start(unnamed("run", "--timeout", "0.01", "--", "/bin/sleep", "60"));
  const { code } = await ended(run);
  expect(code).toBe(EXIT_CODES.tooLong);
});

test("status says why in one line", async () => {
  const { code, said } = await ended(machine.start(unnamed("status")));
  expect({ code, said }).toEqual({ code: EXIT_CODES.forThePerson, said: [`menisk: ${BOOT}`] });
});

test("the hook still judges", async () => {
  const input = JSON.stringify({
    tool_name: "Bash",
    tool_input: { command: "bun test" },
    cwd: machine.repository,
  });
  const { output } = await ended(machine.start(unnamed("hook"), { input }));
  expect(output).toContain('"permissionDecision":"deny"');
});
