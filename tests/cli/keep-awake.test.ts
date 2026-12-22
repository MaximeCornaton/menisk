import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { holdAwake, startHolder } from "../../src/adapters/macos/holder.ts";
import { identityOf, membersOf, processes, startTimes } from "../../src/adapters/processes.ts";
import { QueueStore } from "../../src/adapters/queue-store.ts";
import { heldBy } from "../../src/domain/processes.ts";
import { until } from "../until.ts";
import { HAS_TERMINAL_TOOL, MAIN, TestMachine } from "./machine.ts";

setDefaultTimeout(60_000);

/** Only macOS holds the machine awake: the other systems do nothing, and have nothing to see. */
const ON_MACOS = process.platform === "darwin";
/** Longer than a run of `true` takes on a busy machine; a run that never ends is a hang, not a slow run. */
const EXIT_BOUND_MS = 15_000;
/** What a start that must not happen is given to show itself: the wrapper has ended long before. */
const NOTHING_STARTS_MS = 500;
/** The status of a command that a rule refuses. */
const REFUSED = 2;
const RULES = [
  {
    why: "reason",
    cost: 1,
    timeout: 5,
    cached: false,
    class: "suite",
    match: "^suite",
    refused: "always",
  },
];

let machine: TestMachine;
beforeEach(() => {
  machine = new TestMachine(RULES);
});
afterEach(() => machine.stop());

const sh = (script: string) => ["--", "/bin/sh", "-c", script];

async function output(...command: string[]): Promise<string> {
  return new Response(Bun.spawn(command, { stdout: "pipe" }).stdout).text();
}

/** The pids that macOS says a `caffeinate` asserts on behalf of. */
async function held(): Promise<number[]> {
  const text = await output("pmset", "-g", "assertions");
  return [...text.matchAll(/caffeinate asserting on behalf of Process ID (\d+)/g)].map((one) =>
    Number(one[1]),
  );
}

/** The parent and the group of the shell that runs it, as `ps` tells them. */
const PLACE_OF_SELF = "ps -o ppid=,pgid= -p $$ | tr -s ' '";
/** A job that writes its place once the holder has written its own: the wrapper is then alive to be its parent. */
const AFTER_THE_HOLDER = 'while [ ! -s "$LOG.hold" ]; do sleep 0.1; done';

/**
 * A `caffeinate` that comes first in the PATH of the programs a test starts: it writes its pid, its parent and its
 * group in `$LOG.hold`, then ends with the pid it is given, as the real one does.
 */
function fakeHolder(): Record<string, string> {
  const folder = join(machine.home, "bin");
  mkdirSync(folder);
  const program = join(folder, "caffeinate");
  writeFileSync(
    program,
    `#!/bin/sh\necho "$@ $$ $(${PLACE_OF_SELF})" >> "$LOG.hold"\nwhile kill -0 "$3" 2>/dev/null; do sleep 0.2; done\n`,
  );
  chmodSync(program, 0o755);
  return { PATH: `${folder}:${process.env.PATH}` };
}

/** The pid of the first holder that ran. */
const holderPid = () => Number((holds()[0] ?? "").trim().split(/\s+/)[3]);

const holds = () =>
  existsSync(`${machine.log}.hold`)
    ? readFileSync(`${machine.log}.hold`, "utf8").trim().split("\n")
    : [];

/** The flags of `caffeinate` that hold more than idle sleep: system, display, disk, user activity. */
const STRONGER_THAN_IDLE = ["-s", "-d", "-m", "-u"];

describe("what holds the machine awake on macOS", () => {
  test("caffeinate holds idle sleep only, and ends with the pid", () => {
    expect(holdAwake(4242)).toEqual(["caffeinate", "-i", "-w", "4242"]);
  });

  test.each(STRONGER_THAN_IDLE)("caffeinate never takes %s", (flag) => {
    expect(holdAwake(4242)).not.toContain(flag);
  });
});

describe("a holder that cannot start", () => {
  test("starts nothing and throws nothing", () => {
    expect(() => startHolder("menisk-no-such-program", "-i")).not.toThrow();
  });
});

describe.skipIf(!ON_MACOS)("the holder of a run", () => {
  test("a run ends by itself, and no holder is left behind it", async () => {
    const wrapper = machine.menisk("run", "--", "true");
    const bound = Bun.sleep(EXIT_BOUND_MS).then(() => "hung");
    expect(await Promise.race([wrapper.exited, bound])).toBe(0);
    const watching = new RegExp(`caffeinate -i -w ${wrapper.pid}\\b`);
    expect(
      await until(async () => !watching.test(await output("ps", "-axo", "args")) && "gone"),
    ).toBe("gone");
  });

  test("a refused command starts no holder", async () => {
    const run = machine.start([MAIN, "run", "--", "suite"], { env: fakeHolder() });
    expect(await run.exited).toBe(REFUSED);
    await Bun.sleep(NOTHING_STARTS_MS);
    expect(holds()).toEqual([]);
  });

  test("an accepted run starts one, for idle sleep only, on its own pid", async () => {
    const run = machine.start([MAIN, "run", "--", "true"], {
      env: fakeHolder(),
    });
    expect(await run.exited).toBe(0);
    await until(() => holds().length > 0);
    await Bun.sleep(NOTHING_STARTS_MS);
    const [, ...flags] = holdAwake(run.pid);
    expect(holds().map((line) => line.trim().split(/\s+/).slice(0, flags.length))).toEqual([flags]);
  });

  // What a job holds is what Menisk computes of it: the members of its container, or what is below its command.
  test("the holder is in no member of the container of the job", async () => {
    const wrapper = machine.start(
      [MAIN, "run", ...sh(`${AFTER_THE_HOLDER}; echo $$ >> $LOG; exec sleep 60`)],
      {
        env: fakeHolder(),
      },
    );
    const [command = 0] = await until(
      () => machine.logged().length === 1 && machine.logged().map(Number),
    );
    const store = new QueueStore(join(machine.home, ".menisk", "queue.db"));
    const container = store.running()[0]?.container;
    store.close();
    if (!container) throw new Error("the job has no container");
    const identity = identityOf(wrapper.pid);
    if (!identity) throw new Error("the wrapper is gone");
    const members = membersOf(container, identity);
    expect(members).toContain(command);
    expect(members).not.toContain(holderPid());
  });

  test.skipIf(!HAS_TERMINAL_TOOL)(
    "at a terminal, the holder is not below the command",
    async () => {
      machine.inTerminalWith(
        fakeHolder(),
        "run",
        ...sh(`${AFTER_THE_HOLDER}; echo $$ >> $LOG; exec sleep 60`),
      );
      const [command = 0] = await until(
        () => machine.logged().length === 1 && machine.logged().map(Number),
      );
      const held = heldBy(processes(), [command], (pid) => startTimes([pid]).get(pid));
      expect(held).toContain(command);
      expect(held).not.toContain(holderPid());
    },
  );

  test.skipIf(!HAS_TERMINAL_TOOL)(
    "a wrapper at a terminal that ignores TERM and HUP leaves nothing once stopped",
    async () => {
      const hung = machine.inTerminalRunning(
        sh("trap '' TERM HUP; echo ready >> $LOG; while :; do sleep 1; done").slice(1),
      );
      const wrapper = Number(
        new TextDecoder().decode((await hung.stdout.getReader().read()).value).split("\n")[0],
      );
      await until(() => machine.logged().length === 1);
      await expect(machine.stop()).rejects.toThrow(String(wrapper));
      expect([...startTimes([wrapper]).keys()]).toEqual([]);
    },
  );

  test("idle sleep is held for a job that runs and for one that waits, and for none after", async () => {
    const running = machine.menisk(
      "run",
      "--cost",
      "1000",
      ...sh("echo start >> $LOG; exec sleep 60"),
    );
    await until(() => machine.logged().length === 1);
    const waiting = machine.menisk("run", "--cost", "2", ...sh("true"));
    const line = new TextDecoder().decode((await waiting.stderr.getReader().read()).value);
    expect(line).toContain("waiting, place 1");
    await until(async () => {
      const pids = await held();
      return pids.includes(running.pid) && pids.includes(waiting.pid);
    });
    running.kill("SIGTERM");
    waiting.kill("SIGTERM");
    await Promise.all([running.exited, waiting.exited]);
    await until(async () => {
      const pids = await held();
      return !pids.includes(running.pid) && !pids.includes(waiting.pid);
    });
  });
});
