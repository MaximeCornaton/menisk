import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { until } from "../until.ts";
import { HAS_TERMINAL_TOOL, TestMachine } from "./machine.ts";

// These tests run real processes on pseudo-terminals, on a machine that may be busy.
setDefaultTimeout(60_000);

const RULES = [
  { class: "suite", why: "reason", match: "sleep", cost: 1000, timeout: 5, cached: false },
];
const ESC = String.fromCharCode(27);
const ALTERNATE_ON = `${ESC}[?1049h`;
const ALTERNATE_OFF = `${ESC}[?1049l`;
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
function watch(child: ReturnType<TestMachine["start"]>) {
  let output = "";
  void (async () => {
    const decoder = new TextDecoder();
    for await (const chunk of child.stdout) output += decoder.decode(chunk);
  })();
  return {
    text: () => output,
    type: (text: string) => {
      const stdin = child.stdin as { write(data: Uint8Array): unknown; flush(): unknown };
      stdin.write(BYTE(text));
      stdin.flush();
    },
    /** The pid of the shell that runs the program, the first line. */
    shell: () => Number(output.split("\n")[0]),
    ended: () => until(() => /exit=\d+/.test(output) && output),
    exit: () => Number(/exit=(\d+)/.exec(output)?.[1]),
    restored: () => output.includes("modes=restored"),
  };
}

/** A job that holds a place of the large lane until the test ends. */
async function aJobRuns() {
  machine.menisk("run", "--cost", "1000", "--", "/bin/sleep", "60");
  await until(async () => (await machine.status()).lanes.some((lane) => lane.running.length > 0));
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
    expect(plain.output).toContain("Large jobs: up to ");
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

/** The process of `menisk` of a screen that `onScreen` started with a stalled terminal, once it says which it is. */
async function programOf(screen: ReturnType<typeof watch>) {
  await until(() => /program=\d+/.test(screen.text()));
  const program = Number(/program=(\d+)/.exec(screen.text())?.[1]);
  expect(program).toBeGreaterThan(0);
  return program;
}

const SCREEN_THROWS = join(import.meta.dir, "screen-throws.ts");
const QUIT = "q";
const CTRL_Z = String.fromCharCode(26);
const HANGUP = 129;
const INTERRUPT = 130;
const TERMINATE = 143;
const FAILED = 2;
/** The terminal takes output again after a moment, sooner than the 2 seconds the screen waits for it. */
const SLOW = 1.2;
/** Later than the 0.3 s after which these tests act on a give-back that has begun, and a full second before the 2 s it waits. */
const SLOWER = 1.0;

/** Whether the process is stopped, as Ctrl-Z leaves it. */
const stopped = (pid: number) => stateOf(pid).startsWith("T");

describe.skipIf(!HAS_TERMINAL_TOOL)("a screen whose terminal stops taking output", () => {
  /** A screen on a terminal that never takes output again, and its process. */
  async function stalled() {
    await aJobRuns();
    const screen = watch(machine.onScreen(["status", "--live"], { stall: 0 }));
    return { screen, program: await programOf(screen) };
  }

  test.each([
    ["a hangup", "SIGHUP", HANGUP],
    ["a termination", "SIGTERM", TERMINATE],
    ["an interrupt", "SIGINT", INTERRUPT],
  ] as const)(
    "ends on %s with its code, and the bytes that cannot go out hold nothing",
    async (_, signal, code) => {
      const { screen, program } = await stalled();
      try {
        process.kill(program, signal);
        await screen.ended();
      } finally {
        if (alive(program)) process.kill(program, "SIGKILL");
      }
      expect(screen.exit()).toBe(code);
      expect(alive(program)).toBe(false);
    },
  );

  test("ends on q with the code of a person who left, and writes no picture to it", async () => {
    const { screen, program } = await stalled();
    try {
      // What is typed reaches the process even when its output does not go out.
      screen.type(QUIT);
      await screen.ended();
    } finally {
      if (alive(program)) process.kill(program, "SIGKILL");
    }
    expect(screen.exit()).toBe(0);
  });

  test.each([
    ["the byte Ctrl-Z", (screen: ReturnType<typeof watch>) => screen.type(CTRL_Z)],
    ["SIGTSTP", (_: ReturnType<typeof watch>, program: number) => process.kill(program, "SIGTSTP")],
  ])("a stop by %s is not obeyed in raw mode: the screen ends as lost", async (_, stop) => {
    const { screen, program } = await stalled();
    try {
      stop(screen, program);
      await screen.ended();
    } finally {
      if (alive(program)) process.kill(program, "SIGKILL");
    }
    expect(screen.exit()).toBe(HANGUP);
    expect(alive(program)).toBe(false);
  });

  test("goes on reading, ends when its readings fail with the code of a failure, and says nothing", async () => {
    const { screen, program } = await stalled();
    // Another process keeps the queue: the readings that follow get no answer, until the screen gives up.
    const queue = new Database(join(machine.home, ".menisk", "queue.db"));
    queue.run("begin exclusive");
    try {
      await screen.ended();
    } finally {
      queue.close();
      if (alive(program)) process.kill(program, "SIGKILL");
    }
    expect(screen.exit()).toBe(FAILED);
    expect(alive(program)).toBe(false);
  });
});

describe.skipIf(!HAS_TERMINAL_TOOL)("a screen whose terminal takes its output late", () => {
  async function slow(delay: number) {
    await aJobRuns();
    const screen = watch(machine.onScreen(["status", "--live"], { stall: delay }));
    return { screen, program: await programOf(screen) };
  }

  test("the same failing readings, on a terminal that takes output, end in under ten seconds with the modes back", async () => {
    await aJobRuns();
    const screen = watch(machine.onScreen(["status", "--live"]));
    await until(() => screen.text().includes("suite"));
    const queue = new Database(join(machine.home, ".menisk", "queue.db"));
    queue.run("begin exclusive");
    try {
      await screen.ended();
    } finally {
      queue.close();
    }
    expect(screen.exit()).toBe(FAILED);
    expect(screen.restored()).toBe(true);
  });

  test("gives the terminal back, and leaves the last picture, when it takes them within the wait", async () => {
    const { screen } = await slow(SLOW);
    screen.type(QUIT);
    const text = await screen.ended();
    expect(screen.exit()).toBe(0);
    expect(screen.restored()).toBe(true);
    expect(text.slice(text.lastIndexOf(ALTERNATE_OFF))).toContain("1 running");
  });

  test("a termination that comes while q is being given back is one more ending that does nothing", async () => {
    const { screen, program } = await slow(SLOWER);
    screen.type(QUIT);
    await Bun.sleep(300);
    process.kill(program, "SIGTERM");
    await screen.ended();
    expect(screen.exit()).toBe(0);
    expect(screen.restored()).toBe(true);
    expect(screen.text().split(ALTERNATE_OFF)).toHaveLength(2);
  });

  test("a stop (Ctrl-Z) and then a termination during a slow give-back make one ending, with its code", async () => {
    const { screen, program } = await slow(SLOWER);
    process.kill(program, "SIGTSTP");
    await Bun.sleep(300);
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

  test("a continue that comes while the terminal is being given back resumes nothing: the next one does", async () => {
    const { screen, program } = await slow(SLOWER);
    process.kill(program, "SIGTSTP");
    await Bun.sleep(300);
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
});

describe.skipIf(!HAS_TERMINAL_TOOL)("a screen whose queue has no schema yet", () => {
  test("a file the schema is not made in yet is an idle queue, read again once it is made", async () => {
    const queue = join(machine.home, ".menisk", "queue.db");
    mkdirSync(join(machine.home, ".menisk"), { recursive: true });
    writeFileSync(queue, "");
    const screen = watch(machine.onScreen(["status", "--live"]));
    await until(() => screen.text().includes("Idle"));
    // Longer than the screen waits out a reading that gets no answer: it is not one.
    await Bun.sleep(2500);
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
    await Bun.sleep(3500);
    expect(screen.text()).not.toMatch(/exit=/);
    screen.type(QUIT);
    await screen.ended();
    expect(screen.exit()).toBe(0);
    expect(screen.restored()).toBe(true);
  });
});
