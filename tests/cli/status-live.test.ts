import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { EVERY, PATIENCE } from "../../src/cli/status.ts";
import { GIVE_BACK_WAIT } from "../../src/cli/terminal/screen.ts";
import { ACT_WAITS } from "../../src/domain/acts.ts";
import { SECOND } from "../../src/domain/units.ts";
import { minorsAfterThisOne, PAST_LAST_WAIT_AGO } from "../support.ts";
import { until } from "../until.ts";
import { HAS_TERMINAL_TOOL, runtimeOn, settingsAt, TestMachine } from "./machine.ts";
import { writeOldQueue } from "./old-queue.ts";
import { updateCheckOn } from "./readers.ts";
import { ANSWERED_AGAIN } from "./unanswered-mark.ts";

const RULES = [
  { class: "suite", why: "reason", match: "sleep", cost: 1000, timeout: 5, cached: false },
];
/** The beginning of the notice of a machine whose person wrote no rule. */
const NO_RULE = "Only the general rules apply";
const ESC = String.fromCharCode(27);
const ALTERNATE_ON = `${ESC}[?1049h`;
const ALTERNATE_OFF = `${ESC}[?1049l`;
const HOLDS_MUCH = join(import.meta.dir, "holds-much-mark.ts");
const BYTE = (text: string) => new TextEncoder().encode(text);

let machine: TestMachine;
beforeEach(() => {
  machine = new TestMachine(RULES);
});
afterEach(() => machine.stop());

/**
 * The state `ps` gives of a process, empty when there is none. A process that ended and that nothing has reaped yet
 * is a zombie ("Z"): it is still there for `kill(pid, 0)`, as in a container whose first process reaps nothing.
 */
const stateOf = (pid: number) =>
  Bun.spawnSync(["ps", "-o", "stat=", "-p", String(pid)])
    .stdout.toString()
    .trim();
const alive = (pid: number) => {
  const state = stateOf(pid);
  return state !== "" && !state.startsWith("Z");
};

/** What the terminal program writes, as it comes, and the way to type on it. */
function watch(child: ReturnType<TestMachine["startTyped"]>) {
  let output = "";
  void (async () => {
    const decoder = new TextDecoder();
    for await (const chunk of child.stdout) output += decoder.decode(chunk);
  })();
  return {
    text: () => output,
    type: (text: string) => {
      child.stdin.write(BYTE(text));
      child.stdin.flush();
    },
    /** The pid of the shell that runs the program, the first line. */
    shell: () => Number(output.split("\n")[0]),
    ended: () => until(() => /exit=\d+/.test(output) && output),
    exit: () => Number(/exit=(\d+)/.exec(output)?.[1]),
    restored: () => output.includes("modes=restored"),
    /** The settings of the terminal before the program, once it has ended. */
    found: () => /^settings=(.+?)\r?$/m.exec(output)?.[1],
  };
}

/** A job that holds a place of the queue until the test ends. */
async function aJobRuns() {
  machine.menisk("run", "--cost", "1000", "--", "/bin/sleep", "60");
  await until(async () => (await machine.status()).running.length > 0);
}

describe.skipIf(!HAS_TERMINAL_TOOL)("status at a terminal, started by a person", () => {
  test("shows what runs, leaves on q with the last picture, and gives the terminal back", async () => {
    await aJobRuns();
    const screen = watch(machine.onScreen(["status", "--live"]));
    await until(() => screen.text().includes("suite"));
    expect(screen.text()).toContain(ALTERNATE_ON);
    expect(screen.text()).toContain("1 running");
    expect(screen.text()).not.toContain(ALTERNATE_OFF);
    screen.type("q");
    const text = await screen.ended();
    expect(screen.exit()).toBe(0);
    expect(screen.restored()).toBe(true);
    const after = text.slice(text.lastIndexOf(ALTERNATE_OFF));
    expect(after).toContain("1 running");
    expect(after).toContain("suite");
    // In its own mode again the terminal ends each line of the picture with a \r. The runtime puts the mode back at
    // exit, so what the terminal says once the program is gone does not tell whether the screen did.
    expect(after.slice(0, after.indexOf("modes="))).not.toMatch(/(?<!\r)\n/);
  });

  test("Ctrl-C leaves the same way", async () => {
    await aJobRuns();
    const screen = watch(machine.onScreen(["status", "--live"]));
    await until(() => screen.text().includes("suite"));
    screen.type(String.fromCharCode(3));
    await screen.ended();
    expect(screen.exit()).toBe(0);
    expect(screen.restored()).toBe(true);
    expect(screen.text()).toContain(ALTERNATE_OFF);
  });

  test("a termination signal gives the terminal back and ends with 143", async () => {
    const screen = watch(machine.onScreen(["status", "--live"]));
    await until(() => screen.text().includes(ALTERNATE_ON));
    const found = Bun.spawnSync(["pgrep", "-P", String(screen.shell())])
      .stdout.toString()
      .trim();
    process.kill(Number(found.split("\n")[0]), "SIGTERM");
    await screen.ended();
    expect(screen.exit()).toBe(143);
    expect(screen.restored()).toBe(true);
    expect(screen.text()).toContain(ALTERNATE_OFF);
  });

  test("on a machine with no queue it shows an idle queue, makes nothing, and picks the queue up when a job comes", async () => {
    const queue = join(machine.home, ".menisk", "queue.db");
    const screen = watch(machine.onScreen(["status", "--live"]));
    await until(() => screen.text().includes("Idle"));
    expect(existsSync(queue)).toBe(false);
    await aJobRuns();
    await until(() => screen.text().includes("1 running") && screen.text().includes("suite"));
    screen.type("q");
    await screen.ended();
    expect(screen.exit()).toBe(0);
  });

  test("a short machine says on the live screen who holds the memory", async () => {
    const screen = watch(
      machine.onScreen(["status", "--live"], {
        columns: 200,
        env: { BUN_OPTIONS: `--preload=${HOLDS_MUCH}`, TOLD_PRESSURE: "warning" },
      }),
    );
    // At a terminal the figure is set apart from the words.
    await until(() => screen.text().includes('"node" holds ') && screen.text().includes("19.5 GB"));
    screen.type("q");
    await screen.ended();
    expect(screen.exit()).toBe(0);
  });

  test("the live screen says it of a process of macOS once the system's tool has answered", async () => {
    const screen = watch(
      machine.onScreen(["status", "--live"], {
        columns: 200,
        env: {
          BUN_OPTIONS: `--preload=${HOLDS_MUCH}`,
          TOLD_PRESSURE: "warning",
          TOLD_HOLDER: "macos",
        },
      }),
    );
    await until(() => screen.text().includes('"fseventsd", a process of macOS, holds '));
    screen.type("q");
    await screen.ended();
    expect(screen.exit()).toBe(0);
  });

  test("leaving the screen does not wait for a reading of the system's tool", async () => {
    const screen = watch(
      machine.onScreen(["status", "--live"], {
        env: {
          BUN_OPTIONS: `--preload=${HOLDS_MUCH}`,
          TOLD_PRESSURE: "warning",
          TOLD_HOLDER: "hung",
        },
      }),
    );
    await until(() => screen.text().includes("q to leave"));
    screen.type("q");
    await screen.ended();
    expect(screen.exit()).toBe(0);
  });

  test("says under the threads what a person must know, on the screen and in the picture left", async () => {
    writeFileSync(join(machine.home, ".menisk", "rules.json"), JSON.stringify({ rules: [] }));
    // The answer about a newer version is kept in a queue that is there.
    await aJobRuns();
    const screen = watch(machine.onScreen(["status", "--live"], { env: updateCheckOn(machine) }));
    const notices = [NO_RULE, `menisk ${minorsAfterThisOne(1)} is out`];
    await until(() => notices.every((one) => screen.text().includes(one)));
    screen.type(QUIT);
    const text = await screen.ended();
    const left = text.slice(text.lastIndexOf(ALTERNATE_OFF));
    for (const one of notices) expect(left).toContain(one);
  });

  test("a command left behind long ago still holds its place, and is shown and not touched; a status that prints once asks it to end, and a later one gives its place up", async () => {
    machine.leaveOneBehind(PAST_LAST_WAIT_AGO);
    const screen = watch(machine.onScreen(["status", "--live"]));
    await until(() => screen.text().includes("left behind, to be stopped"));
    expect(screen.text()).toContain("1 running");
    expect(screen.text()).not.toContain("place freed");
    screen.type("q");
    await screen.ended();
    expect(machine.rows("select id from job")).toHaveLength(1);
    const once = await machine.result(machine.menisk("status"));
    expect(once.output).not.toContain("left behind");
    expect(machine.rows("select job_id from job_stop")).toHaveLength(1);
    await machine.result(machine.menisk("status"));
    expect(machine.rows("select id from job")).toEqual([]);
  });

  test("a container that nobody watches is shown, counted and untouched; a status that prints once stops it", async () => {
    await machine.abandonOne(PAST_LAST_WAIT_AGO);
    const screen = watch(machine.onScreen(["status", "--live"]));
    await until(() => screen.text().includes("abandoned, to be stopped"));
    expect(screen.text()).toContain("1 running");
    screen.type("q");
    await screen.ended();
    expect(machine.rows("select job_id from job_stop")).toEqual([]);
    const once = await machine.result(machine.menisk("status"));
    expect(once.output).toContain("1 running");
    expect(machine.rows("select job_id from job_stop")).toHaveLength(1);
  });

  test("a queue of the oldest schema is shown once status has brought it up to date", async () => {
    writeOldQueue(machine);
    const screen = watch(machine.onScreen(["status", "--live"]));
    await until(() => screen.text().includes("Idle"));
    screen.type("q");
    await screen.ended();
    expect(screen.exit()).toBe(0);
    expect(
      machine.rows("select name from sqlite_master where name = 'job_container'"),
    ).toHaveLength(1);
  });

  test("a window of 40 columns gets no line wider than it", async () => {
    await aJobRuns();
    const screen = watch(machine.onScreen(["status", "--live"], { columns: 40, rows: 24 }));
    await until(() => screen.text().includes("suite"));
    screen.type("q");
    const text = await screen.ended();
    const plain = text
      .slice(text.lastIndexOf(ALTERNATE_OFF))
      .replaceAll(new RegExp(`${ESC}\\[[0-9;?]*[A-Za-z]`, "g"), "");
    for (const line of plain.split(/\r?\n/)) expect([...line].length).toBeLessThanOrEqual(40);
  });
});

describe.skipIf(!HAS_TERMINAL_TOOL)("status that prints once", () => {
  test("at a terminal without --live, whoever started it", async () => {
    await aJobRuns();
    // Under an agent, as by a person: a terminal alone is no reason to open a screen.
    for (const env of [{}, { CLAUDE_PID: String(process.pid) }]) {
      const screen = watch(machine.onScreen(["status"], { env }));
      await screen.ended();
      expect(screen.exit()).toBe(0);
      expect(screen.text()).toContain("1 running");
      expect(screen.text()).not.toContain(ALTERNATE_ON);
    }
  });

  test("with --live and --json, or TERM=dumb: once, and it says why on stderr", async () => {
    const json = watch(machine.onScreen(["status", "--live", "--json"]));
    await json.ended();
    expect(json.exit()).toBe(0);
    expect(json.text()).not.toContain(ALTERNATE_ON);
    expect(json.text()).toContain("menisk: --live needs a terminal");
    const dumb = watch(machine.onScreen(["status", "--live"], { env: { TERM: "dumb" } }));
    await dumb.ended();
    expect(dumb.exit()).toBe(0);
    expect(dumb.text()).not.toContain(ALTERNATE_ON);
    expect(dumb.text()).toContain("menisk: --live needs a terminal");
  });

  test("through a pipe, with --live too, it is the text it always was", async () => {
    const plain = await machine.result(machine.menisk("status"));
    expect(plain.code).toBe(0);
    expect(plain.output.split("\n")[0]).toBe("Idle. Nothing runs and nothing waits.");
    expect(plain.output).toContain("Queue: up to ");
    expect(plain.output).not.toContain(ESC);
    const asked = await machine.result(machine.menisk("status", "--live"));
    expect(asked.code).toBe(0);
    expect(asked.output).toBe(plain.output);
    expect(asked.errors).toContain("menisk: --live needs a terminal");
  });
});

describe.skipIf(!HAS_TERMINAL_TOOL)("a screen whose terminal goes away", () => {
  test("ends when the terminal is closed with nothing to hang it up, and does not spin", async () => {
    const screen = watch(machine.onScreen(["status", "--live"], { hangup: true }));
    await until(() => /^\d+\n/.test(screen.text()) && screen.text().includes(ALTERNATE_ON));
    await until(() => /program=\d+/.test(screen.text()));
    const menisk = Number(/program=(\d+)/.exec(screen.text())?.[1]);
    expect(menisk).toBeGreaterThan(0);
    await until(() => !alive(menisk));
    expect(alive(menisk)).toBe(false);
  });
});

describe.skipIf(!HAS_TERMINAL_TOOL)("a screen that a shell holds as a job", () => {
  const LIVE = '"$MAIN" status --live';
  /** How many times the terminal was put on the screen. */
  const shows = (screen: ReturnType<typeof watch>) => screen.text().split(ALTERNATE_ON).length - 1;
  const shown = (screen: ReturnType<typeof watch>, times: number) =>
    until(() => shows(screen) === times);

  /** Waits until the shell has said so many times that its job is stopped, which it does before a prompt. */
  const stoppedFor = (screen: ReturnType<typeof watch>, times: number) =>
    until(() => {
      screen.type("\n");
      return screen.text().split("Stopped").length - 1 >= times;
    });

  /** Leaves the screen by `q`, and gives its status as the shell tells it. */
  async function leftWith(screen: ReturnType<typeof watch>) {
    screen.type(QUIT);
    await until(() => screen.text().split(ALTERNATE_OFF).length > shows(screen));
    screen.type("exit $?\n");
    await screen.ended();
    return screen.exit();
  }

  test("comes back with fg after Ctrl-Z and bg: its change of the modes, made in the background, stopped it", async () => {
    const screen = watch(machine.shellOnScreen());
    screen.type(`${LIVE}\n`);
    await shown(screen, 1);
    screen.type(CTRL_Z);
    await stoppedFor(screen, 1);
    screen.type("bg\n");
    // The shell says again that it is stopped: the system did it, as it asked for the terminal.
    await stoppedFor(screen, 2);
    screen.type("fg\n");
    await shown(screen, 2);
    expect(await leftWith(screen)).toBe(0);
  });

  test("started in the background, it shows with fg", async () => {
    const screen = watch(machine.shellOnScreen());
    screen.type(`${LIVE} &\n`);
    await stoppedFor(screen, 1);
    screen.type("fg\n");
    await shown(screen, 1);
    expect(await leftWith(screen)).toBe(0);
  });
});

/** The process of `menisk` of a screen that `onScreen` started with a stalled terminal, once it says which it is. */
async function programOf(screen: ReturnType<typeof watch>) {
  await until(() => /program=\d+/.test(screen.text()));
  const program = Number(/program=(\d+)/.exec(screen.text())?.[1]);
  expect(program).toBeGreaterThan(0);
  return program;
}

const SCREEN_THROWS = join(import.meta.dir, "screen-throws.ts");
const UNANSWERED = join(import.meta.dir, "unanswered.ts");
const QUIT = "q";
const CTRL_Z = String.fromCharCode(26);
const HANGUP = 129;
const INTERRUPT = 130;
const TERMINATE = 143;
const FAILED = 2;
/** How long after a give-back has begun these tests act on it, in milliseconds. */
const MOMENT = 300;
/**
 * Seconds before a terminal that is slow takes output again: half of what the screen waits for it, so later than a
 * MOMENT and with as much margin before the wait ends.
 */
const SLOW = GIVE_BACK_WAIT / 2 / SECOND;
/** Longer than the screen waits out readings that get no answer: what is shown is not one, so it stays up. */
const PAST_PATIENCE = PATIENCE * EVERY + ACT_WAITS.live.wait;
/**
 * What a person is promised, whatever the figures behind it: a queue that a writer holds is waited for, five
 * seconds at least, before the screen gives up (docs/usage.md says it). Written as it is said, not derived: a
 * figure that changed would change what this is compared to.
 */
const WAITS_AT_LEAST = 5000;

/** Milliseconds a test waits for the queue to be free to take it: the holds measured are 5 ms or less, this is far above them. */
const TAKES_AT_MOST = 2000;

/** Whether the process is stopped, as Ctrl-Z leaves it. */
const stopped = (pid: number) => stateOf(pid).startsWith("T");

/** Another process keeps the queue: the readings that follow get no answer, until the screen gives up. */
function keepsQueue() {
  const queue = new Database(join(machine.home, ".menisk", "queue.db"));
  // Others read and write the queue as it is taken: it is waited for, for a bound far above their holds.
  queue.run(`pragma busy_timeout = ${TAKES_AT_MOST}`);
  queue.run("begin exclusive");
  return { kept: Date.now(), release: () => queue.close() };
}

describe.skipIf(!HAS_TERMINAL_TOOL)("a screen whose terminal stops taking output", () => {
  /** A screen on a terminal that never takes output again, and its process. */
  async function stalled(
    stall: 0 | "from the start" = 0,
    loaded: { preload?: string; env?: Record<string, string> } = {},
  ) {
    await aJobRuns();
    const screen = watch(machine.onScreen(["status", "--live"], { ...loaded, stall }));
    return { screen, program: await programOf(screen) };
  }

  /**
   * The end of the screen, and of its process: whatever is left of it is killed, so that nothing stays. The end takes
   * the whole wait of the give-back: one that is sooner says that this terminal still took output, and proves nothing.
   */
  async function endsWith(screen: ReturnType<typeof watch>, program: number) {
    const asked = Date.now();
    try {
      await screen.ended();
      await until(() => !alive(program));
    } finally {
      if (alive(program)) process.kill(program, "SIGKILL");
    }
    expect(Date.now() - asked).toBeGreaterThanOrEqual(GIVE_BACK_WAIT);
  }

  const SIGNALS = [
    ["a hangup", "SIGHUP", HANGUP],
    ["a termination", "SIGTERM", TERMINATE],
    ["an interrupt", "SIGINT", INTERRUPT],
  ] as const;

  test.each(SIGNALS)(
    "ends on %s with its code and the modes back, and the bytes that cannot go out hold nothing",
    async (_, signal, code) => {
      const { screen, program } = await stalled();
      process.kill(program, signal);
      await endsWith(screen, program);
      expect(screen.exit()).toBe(code);
      expect(screen.restored()).toBe(true);
    },
  );

  // Changing the modes must not wait for the terminal: the screen is started on one that already takes nothing.
  test.each(SIGNALS)(
    "ends on %s with its code when the terminal took nothing from the start",
    async (_, signal, code) => {
      const { screen, program } = await stalled("from the start");
      process.kill(program, signal);
      await endsWith(screen, program);
      expect(screen.exit()).toBe(code);
      expect(screen.restored()).toBe(true);
    },
  );

  test("ends on q with the code of a person who left, within the one wait, and writes no picture to it", async () => {
    const waits = machine.told();
    const { screen, program } = await stalled(0, waits);
    // What is typed reaches the process even when its output does not go out.
    screen.type(QUIT);
    await endsWith(screen, program);
    expect(screen.exit()).toBe(0);
    // The last picture is not offered to a terminal that took nothing: it would be a second wait as long.
    expect(waits.figures("within").filter((wait) => wait === GIVE_BACK_WAIT)).toHaveLength(1);
  });

  test.each([
    ["the byte Ctrl-Z", (screen: ReturnType<typeof watch>) => screen.type(CTRL_Z)],
    ["SIGTSTP", (_: ReturnType<typeof watch>, program: number) => process.kill(program, "SIGTSTP")],
  ])("a stop by %s is not obeyed in raw mode: the screen ends as lost", async (_, stop) => {
    const { screen, program } = await stalled();
    stop(screen, program);
    await endsWith(screen, program);
    expect(screen.exit()).toBe(HANGUP);
  });

  test("goes on reading, ends when its readings fail with the code of a failure, and says nothing", async () => {
    const { screen, program } = await stalled();
    const { kept, release } = keepsQueue();
    try {
      await endsWith(screen, program);
    } finally {
      release();
    }
    expect(screen.exit()).toBe(FAILED);
    expect(Date.now() - kept).toBeGreaterThanOrEqual(WAITS_AT_LEAST);
  });

  test("a reading that fails while the terminal is being given back for a stop does not end the screen: the process stops", async () => {
    const marker = join(machine.home, "reading-fails");
    const screen = watch(
      machine.onScreen(["look", marker], { program: SCREEN_THROWS, stall: SLOW }),
    );
    const program = await programOf(screen);
    screen.type(CTRL_Z);
    // The reading that follows fails, while the terminal still has not taken the bytes that give it back.
    await Bun.sleep(MOMENT);
    writeFileSync(marker, "");
    try {
      await until(() => stopped(program));
    } finally {
      if (alive(program)) process.kill(program, "SIGKILL");
    }
  });
});

describe.skipIf(!HAS_TERMINAL_TOOL)("a screen whose terminal takes its output late", () => {
  async function slow(delay: number) {
    await aJobRuns();
    const screen = watch(machine.onScreen(["status", "--live"], { stall: delay }));
    return { screen, program: await programOf(screen) };
  }

  test("the same failing readings, on a terminal that takes output, end the screen with the modes back", async () => {
    await aJobRuns();
    const screen = watch(machine.onScreen(["status", "--live"]));
    await until(() => screen.text().includes("suite"));
    const { kept, release } = keepsQueue();
    try {
      await screen.ended();
    } finally {
      release();
    }
    expect(screen.exit()).toBe(FAILED);
    expect(screen.restored()).toBe(true);
    // A queue held by a writer is a queue that is busy, never one that cannot be used.
    expect(screen.text()).not.toContain("cannot be used");
    expect(Date.now() - kept).toBeGreaterThanOrEqual(WAITS_AT_LEAST);
  });

  test("gives the terminal back, and leaves the last picture, when it takes them within the wait", async () => {
    const { screen } = await slow(SLOW);
    screen.type(QUIT);
    const text = await screen.ended();
    expect(screen.exit()).toBe(0);
    expect(screen.restored()).toBe(true);
    expect(text.slice(text.lastIndexOf(ALTERNATE_OFF))).toContain("1 running");
  });

  test("what is typed while it is being given back is not read by it: the next to have the terminal gets it", async () => {
    const leaving = join(machine.home, "leaving");
    const screen = watch(
      machine.scriptOnScreen(
        '"$@"; read -r line; echo "read: $line"',
        [...runtimeOn(SCREEN_THROWS), "leaving", leaving],
        { stall: SLOW },
      ),
    );
    await programOf(screen);
    screen.type(QUIT);
    // The terminal takes nothing yet: the screen is giving it back until it does.
    await until(() => existsSync(leaving));
    screen.type("typed\n");
    expect(await screen.ended()).toContain("read: typed");
    expect(screen.restored()).toBe(true);
  });

  test("a termination that comes while q is being given back is one more ending that does nothing", async () => {
    const { screen, program } = await slow(SLOW);
    screen.type(QUIT);
    await Bun.sleep(MOMENT);
    process.kill(program, "SIGTERM");
    await screen.ended();
    expect(screen.exit()).toBe(0);
    expect(screen.restored()).toBe(true);
    expect(screen.text().split(ALTERNATE_OFF)).toHaveLength(2);
  });

  test("a stop (Ctrl-Z) and then a termination during a slow give-back make one ending, with its code", async () => {
    const { screen, program } = await slow(SLOW);
    process.kill(program, "SIGTSTP");
    await Bun.sleep(MOMENT);
    process.kill(program, "SIGTERM");
    try {
      await screen.ended();
    } finally {
      // A process that was stopped for good by the stop would still be here.
      if (alive(program)) process.kill(program, "SIGKILL");
    }
    expect(screen.exit()).toBe(TERMINATE);
    expect(screen.restored()).toBe(true);
    expect(screen.text().split(ALTERNATE_OFF)).toHaveLength(2);
  });

  test("a stop leaves the terminal as it was found while the process is stopped", async () => {
    const { screen, program } = await slow(SLOW);
    const taken = settingsAt(program);
    screen.type(CTRL_Z);
    let stoppedWith = "";
    try {
      await until(() => stopped(program));
      // The end of the process puts them back too: only now does the terminal say what the screen did.
      stoppedWith = settingsAt(program);
    } finally {
      if (alive(program)) process.kill(program, "SIGKILL");
    }
    await screen.ended();
    expect(stoppedWith).not.toBe(taken);
    expect(screen.found()).toBe(stoppedWith);
  });

  test("a continue that comes while the terminal is being given back resumes nothing: the next one does", async () => {
    const { screen, program } = await slow(SLOW);
    process.kill(program, "SIGTSTP");
    await Bun.sleep(MOMENT);
    process.kill(program, "SIGCONT");
    try {
      // The terminal is given back, and then the process stops itself, as the stop asked.
      await until(() => stopped(program));
      process.kill(program, "SIGCONT");
      await until(() => screen.text().split(ALTERNATE_ON).length > 2);
      screen.type(QUIT);
      await screen.ended();
    } finally {
      if (alive(program)) process.kill(program, "SIGKILL");
    }
    expect(screen.exit()).toBe(0);
    expect(screen.restored()).toBe(true);
  });
});

describe.skipIf(!HAS_TERMINAL_TOOL)("a screen whose picture breaks", () => {
  test.each([
    ["on a resize", "resize"],
    ["when it is asked what stays after q", "last"],
  ])("ends with an error and the terminal given back, %s", async (_, breaks) => {
    const screen = watch(machine.onScreen([breaks], { program: SCREEN_THROWS }));
    await until(() => screen.text().includes(ALTERNATE_ON));
    if (breaks === "last") screen.type(QUIT);
    await screen.ended();
    expect(screen.exit()).toBe(FAILED);
    expect(screen.restored()).toBe(true);
    expect(screen.text()).toContain(ALTERNATE_OFF);
  });

  test("a terminal that cannot be taken again after a stop ends the screen as lost, the terminal given back", async () => {
    const screen = watch(machine.onScreen(["take"], { program: SCREEN_THROWS }));
    await until(() => screen.text().includes(ALTERNATE_ON));
    screen.type(CTRL_Z);
    await screen.ended();
    expect(screen.exit()).toBe(HANGUP);
    expect(screen.restored()).toBe(true);
    expect(screen.text()).toContain(ALTERNATE_OFF);
  });
});

describe.skipIf(!HAS_TERMINAL_TOOL)("a screen whose readings get no answer now and then", () => {
  test("they are counted from the last good one: two short runs do not add up", async () => {
    await aJobRuns();
    const answered = join(machine.home, "answered-again");
    const screen = watch(
      machine.onScreen(["status", "--live"], {
        preload: UNANSWERED,
        env: { [ANSWERED_AGAIN]: answered },
      }),
    );
    // A screen that ended is told at once, not after the whole wait.
    await until(() => existsSync(answered) || screen.text().includes("exit="));
    expect(screen.text()).not.toContain("exit=");
    screen.type(QUIT);
    await screen.ended();
    expect(screen.exit()).toBe(0);
  });
});

describe.skipIf(!HAS_TERMINAL_TOOL)("a screen whose queue has no schema yet", () => {
  test("a file the schema is not made in yet is an idle queue, read again once it is made", async () => {
    const queue = join(machine.home, ".menisk", "queue.db");
    mkdirSync(join(machine.home, ".menisk"), { recursive: true });
    writeFileSync(queue, "");
    const screen = watch(machine.onScreen(["status", "--live"]));
    await until(() => screen.text().includes("Idle"));
    // Longer than the screen waits out a reading that gets no answer: it is not one.
    await Bun.sleep(PAST_PATIENCE);
    expect(screen.text()).not.toMatch(/exit=/);
    await aJobRuns();
    await until(() => screen.text().includes("1 running") && screen.text().includes("suite"));
    screen.type(QUIT);
    await screen.ended();
    expect(screen.exit()).toBe(0);
  });

  test("a queue deleted while it is shown is an idle one, with no error", async () => {
    await aJobRuns();
    const screen = watch(machine.onScreen(["status", "--live"]));
    await until(() => screen.text().includes("suite"));
    rmSync(join(machine.home, ".menisk", "queue.db"));
    // The reader opens what lies there now, which is nothing: no job runs any more.
    await until(() => screen.text().includes("Idle"));
    await Bun.sleep(PAST_PATIENCE);
    expect(screen.text()).not.toMatch(/exit=/);
    screen.type(QUIT);
    await screen.ended();
    expect(screen.exit()).toBe(0);
    expect(screen.restored()).toBe(true);
  });
});
