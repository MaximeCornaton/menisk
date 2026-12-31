import { afterEach, beforeEach, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { until } from "../until.ts";
import { fromSources, TestMachine, untilThere } from "./machine.ts";
import { NOT_GUARDED } from "./unread-ceiling-mark.ts";

// The real program under the sandbox of an agent: it refuses facts that Menisk asks, and a wait for one never ends.

const PROFILE = join(import.meta.dir, "agent-sandbox.sb");
const PRESSURE = "macOS refuses to tell its memory pressure";
const MEMORY = "macOS refuses to tell its memory";
const BESIDE = "so the command runs beside the queue";

let machine: TestMachine;
beforeEach(() => {
  machine = new TestMachine();
});
afterEach(() => machine.stop());

/** Menisk under this profile of `sandbox-exec`. */
const sandboxed = (args: string[], profile = PROFILE, input = "") =>
  machine.start(["/usr/bin/sandbox-exec", "-f", profile, ...fromSources(), ...args], { input });

/** The profile of an agent that does not let the size of the memory be read either. */
function withoutMemory(): string {
  const profile = join(machine.home, "without-memory.sb");
  writeFileSync(profile, readFileSync(PROFILE, "utf8").replace('(sysctl-name "hw.memsize")\n', ""));
  return profile;
}

/** What is said beside the output, once the program has ended: a program that waits for ever fails the test. */
async function ended(child: ReturnType<typeof sandboxed>) {
  await until(() => child.exitCode !== null);
  const { output, errors, code } = await machine.result(child);
  return { output, code, said: errors.split("\n").filter((line) => line !== "") };
}

test.skipIf(process.platform !== "darwin")(
  "a command runs beside the queue and unguarded, each said once",
  async () => {
    const run = sandboxed(["run", "--", "/bin/sh", "-c", "echo ran; exit 3"]);
    expect(await ended(run)).toEqual({
      output: "ran\n",
      code: 3,
      said: [`menisk: ${PRESSURE}, ${BESIDE}`, `menisk: ${NOT_GUARDED}`],
    });
  },
);

test.skipIf(process.platform !== "darwin")("two commands take turns beside the queue", async () => {
  const first = sandboxed([
    "run",
    "--",
    "/bin/sh",
    "-c",
    `echo first >> $LOG; ${untilThere("$LOG.go")}`,
  ]);
  await until(() => machine.logged().includes("first"));
  const second = sandboxed(["run", "--", "/bin/sh", "-c", "echo second >> $LOG"]);
  let said = "";
  void (async () => {
    for await (const chunk of second.stderr) said += new TextDecoder().decode(chunk);
  })();
  await until(() => said.includes("waits for the command beside the queue"));
  expect(machine.logged()).toEqual(["first"]);
  writeFileSync(`${machine.log}.go`, "");
  await until(() => second.exitCode !== null && first.exitCode !== null);
  expect(machine.logged()).toEqual(["first", "second"]);
});

test.skipIf(process.platform !== "darwin")(
  "a command whose memory is refused runs too",
  async () => {
    const run = sandboxed(["run", "--", "/bin/echo", "ran"], withoutMemory());
    const { output, code, said } = await ended(run);
    expect({ output, code }).toEqual({ output: "ran\n", code: 0 });
    expect(said[0]).toBe(`menisk: ${MEMORY}, ${BESIDE}`);
  },
);

test.skipIf(process.platform !== "darwin")("a time limit stops all of a command", async () => {
  const run = sandboxed(["run", "--timeout", "0.01", "--", "/bin/sleep", "60"]);
  const { code, said } = await ended(run);
  expect(code).not.toBe(0);
  expect(said.filter((line) => line.includes("cannot be listed"))).toEqual([]);
  expect(said.filter((line) => line.includes("still there"))).toEqual([]);
});

test.skipIf(process.platform !== "darwin")("status answers in one line", async () => {
  expect(await ended(sandboxed(["status"]))).toMatchObject({ said: [`menisk: ${PRESSURE}`] });
});

test.skipIf(process.platform !== "darwin")(
  "the hook still judges, and says nothing where it cannot",
  async () => {
    const asked = JSON.stringify({
      tool_name: "Bash",
      tool_input: { command: "bun test" },
      cwd: machine.repository,
    });
    const judged = await ended(sandboxed(["hook"], PROFILE, asked));
    expect(judged.output).toContain('"permissionDecision":"deny"');
    const blind = await ended(sandboxed(["hook"], withoutMemory(), asked));
    expect(blind).toEqual({ output: "", code: 0, said: [] });
  },
);
