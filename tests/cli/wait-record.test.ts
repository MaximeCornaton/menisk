import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { QueueStore } from "../../src/adapters/queue-store.ts";
import { ACT_WAITS } from "../../src/domain/acts.ts";
import { HOOK_EXIT_CODES } from "../../src/domain/exit-codes.ts";
import { ENDING_SIGNALS } from "../../src/domain/signals.ts";
import { decodeLine, WAIT_RECORD_FOLDER } from "../../src/domain/wait-record.ts";
import { holdLock } from "../adapters/holder.ts";
import { bun, SH } from "../children.ts";
import { SIGNALS_REACH } from "../platform.ts";
import { inAct, simulatedProcess } from "../support.ts";
import { until } from "../until.ts";
import { MAIN, TestMachine } from "./machine.ts";

// What the record of waits looks like from outside: written when a process ends, never when the hook runs.
setDefaultTimeout(60_000);

const RULES = [
  { class: "suite", why: "reason", match: "^bun test$", cost: 1, timeout: 5, cached: false },
];

let machine: TestMachine;
beforeEach(() => {
  machine = new TestMachine(RULES);
});
afterEach(() => machine.stop());

const queueFile = () => join(machine.home, ".menisk", "queue.db");
const recordFolder = () => join(machine.home, ".menisk", WAIT_RECORD_FOLDER);
const recorded = () =>
  existsSync(recordFolder())
    ? readdirSync(recordFolder()).flatMap((name) =>
        readFileSync(join(recordFolder(), name), "utf8")
          .split("\n")
          .filter(Boolean)
          .map((text) => decodeLine(text, ACT_WAITS)),
      )
    : [];
const makeQueue = () => {
  const store = new QueueStore(queueFile(), simulatedProcess());
  inAct(store, () => {});
  store.close();
};

test("a menisk run that waits for a held queue writes its waits when it ends", async () => {
  makeQueue();
  const holder = await holdLock(queueFile());
  let errors = "";
  const child = machine.menisk("run", "--", ...bun(""));
  const read = (async () => {
    for await (const chunk of child.stderr) errors += new TextDecoder().decode(chunk);
  })();
  try {
    await until(() => errors.includes("busy"));
  } finally {
    await holder.release();
  }
  expect(await child.exited).toBe(0);
  await read;
  const polls = recorded().filter((line) => line?.act === "runPoll");
  expect(polls.reduce((sum, line) => sum + (line?.gaveUp ?? 0), 0)).toBeGreaterThanOrEqual(1);
});

test("a record that cannot be written changes nothing a run says or how it ends", async () => {
  const run = () =>
    machine.result(machine.menisk("run", "--", SH, "-c", "echo out; echo err >&2; exit 3"));
  const written = await run();
  expect(recorded().map((line) => line?.act)).toContain("runPoll");
  const other = new TestMachine(RULES);
  try {
    writeFileSync(join(other.home, ".menisk", WAIT_RECORD_FOLDER), "in the way");
    const blocked = await other.result(
      other.menisk("run", "--", SH, "-c", "echo out; echo err >&2; exit 3"),
    );
    expect(blocked).toEqual(written);
  } finally {
    await other.stop();
  }
});

// A process that Windows stops runs no code of its own: what it measured is lost with it.
describe.skipIf(!SIGNALS_REACH).each(ENDING_SIGNALS.map((signal) => [signal]))(
  "a menisk run stopped by %s",
  (signal) => {
    test("writes its waits", async () => {
      makeQueue();
      // Larger than any lane: the first job runs alone, the second waits for it.
      const first = machine.menisk("run", "--cost", "1000", "--", "/bin/sleep", "30");
      await until(
        () => machine.rows("select id from job where started_at is not null").length === 1,
      );
      const second = machine.menisk("run", "--cost", "1000", "--", "/usr/bin/true");
      await until(() => machine.rows("select id from job").length === 2);
      second.kill(signal);
      await second.exited;
      // The first one still runs, so what is written is the second's.
      expect(recorded().map((line) => line?.act)).toEqual(["runPoll"]);
      first.kill("SIGTERM");
      await first.exited;
    });
  },
);

test("on a machine with no queue, history meets no lock and creates no record", async () => {
  expect((await machine.result(machine.menisk("history"))).code).toBe(0);
  expect([existsSync(queueFile()), existsSync(recordFolder())]).toEqual([false, false]);
});

describe("what keeps no record", () => {
  /** Says, in the log, that a program loaded the adapter of the record. */
  const seeing = () => {
    const preload = join(machine.home, "preload.ts");
    writeFileSync(
      preload,
      `import { appendFileSync, readFileSync } from "node:fs";
Bun.plugin({
  name: "seen",
  setup(build) {
    build.onLoad({ filter: /adapters[\\\\/]wait-record\\.ts$/ }, ({ path }) => {
      appendFileSync(${JSON.stringify(machine.log)}, "loaded\\n");
      return { contents: readFileSync(path, "utf8"), loader: "ts" };
    });
  },
});`,
    );
    return preload;
  };
  const program = (args: string[], input = "") =>
    machine.result(
      machine.start([process.execPath, "--preload", seeing(), MAIN, ...args], { input }),
    );

  test("the hook and explain write nothing and load no adapter, a command that records loads it", async () => {
    makeQueue();
    const call = JSON.stringify({
      cwd: machine.repository,
      tool_name: "Bash",
      tool_input: { command: "bun test" },
    });
    const holder = await holdLock(queueFile());
    try {
      // It went to the queue and gave up: the act that keeps no record is the one measured here.
      const { code, errors } = await program(["hook"], call);
      expect(code).toBe(HOOK_EXIT_CODES.nonBlockingError);
      expect(errors).toContain("busy");
    } finally {
      await holder.release();
    }
    expect((await program(["explain", "--", "bun", "test"])).code).toBe(0);
    expect(existsSync(recordFolder())).toBe(false);
    expect(machine.logged()).toEqual([]);
    await program(["history"]);
    expect(machine.logged()).toEqual(["loaded"]);
    expect(recorded().map((line) => line?.act)).toEqual(["history"]);
  });
});
