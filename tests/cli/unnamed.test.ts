import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync } from "node:fs";
import { join } from "node:path";
import { EXIT_CODES } from "../../src/domain/exit-codes.ts";
import { until, within } from "../until.ts";
import { fromSources, MAIN, TestMachine } from "./machine.ts";
import { NAMED_TIMES } from "./named-mark.ts";

// The real program on a system that names no process: it cannot tell what runs inside what, so no command waits.

const UNNAMED = join(import.meta.dir, "unnamed.ts");
const HIDDEN_PROC = join(import.meta.dir, "hidden-proc.ts");
const NAMED = join(import.meta.dir, "named.ts");
const BOOT = "Linux does not tell its boot (EACCES)";
/** Milliseconds a job inside another has to end: it waits for nothing. */
const NESTED_BOUND = 15_000;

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

test.each([
  ["no boot id", UNNAMED, BOOT],
  ["a /proc that does not show the run", HIDDEN_PROC, "Linux does not tell which process this is"],
])("with %s a command runs, and answers with its own code", async (_, preload, why) => {
  const script = "echo ran; exit 3";
  const run = machine.start([...fromSources(preload), "run", "--", "/bin/sh", "-c", script]);
  const { output, code, said } = await ended(run);
  expect({ output, code }).toEqual({ output: "ran\n", code: 3 });
  expect(said.join("\n")).toContain(`menisk: ${why}`);
  expect(said.join("\n")).toContain("so the command runs beside the queue");
});

test("where /proc does not show the guard, the line of no container says that, and guesses nothing", async () => {
  const run = machine.start([...fromSources(HIDDEN_PROC), "run", "--", "/bin/echo", "ran"]);
  const { said } = await ended(run);
  expect(said).toContain(
    "menisk: no container (its guard ended at once, or the system does not tell of it), so the command runs as it did before them",
  );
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

/** \`menisk run\` on a system that names it \`times\` times, then fails to for this time. */
const named = (times: number, ...args: string[]) =>
  machine.start([...fromSources(NAMED), "run", "--", ...args], {
    env: { [NAMED_TIMES]: String(times) },
  });

test("a run named once says so to what it starts: a job inside it beside a lost queue does not wait for it", async () => {
  expect((await ended(machine.start([...fromSources(), "run", "--", "/bin/echo"]))).code).toBe(0);
  machine.damageQueue();
  const run = named(1, "/bin/sh", "-c", '"$0" run -- /bin/echo nested', MAIN);
  expect(await within(() => run.exitCode !== null, NESTED_BOUND)).toBe(true);
  const { output, code } = await machine.result(run);
  expect({ output, code }).toEqual({ output: "nested\n", code: 0 });
});

test("a run that is not named this time ends, its command not started, though no key can be made", async () => {
  chmodSync(join(machine.home, ".menisk"), 0o500);
  // A value to hide: naming the command needs the key, which cannot be made.
  const { output, code, said } = await ended(named(0, "env", "NODE_ENV=fake", "/bin/echo", "ran"));
  chmodSync(join(machine.home, ".menisk"), 0o700);
  expect({ output, code }).toEqual({ output: "", code: EXIT_CODES.forThePerson });
  expect(said.join("\n")).toContain("the system does not describe processes");
});
