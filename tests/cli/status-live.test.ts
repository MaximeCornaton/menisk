import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, statSync } from "node:fs";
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

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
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

describe.skipIf(!HAS_TERMINAL_TOOL)("a screen whose terminal stops taking output", () => {
  test("keeps reading, and ends on a hangup signal", async () => {
    const counts = join(machine.home, "readings");
    const screen = watch(
      machine.onScreen([counts], {
        stall: true,
        rows: 200,
        columns: 400,
        program: join(import.meta.dir, "stalled-screen.ts"),
      }),
    );
    await until(() => /program=\d+/.test(screen.text()));
    const program = Number(/program=(\d+)/.exec(screen.text())?.[1]);
    expect(program).toBeGreaterThan(0);
    const readings = () => (existsSync(counts) ? statSync(counts).size : 0);
    try {
      // The terminal is full by now. The process still lives: it goes on reading.
      const before = readings();
      await until(() => readings() > before + 5);
      process.kill(program, "SIGHUP");
      // It ends: the signal was heard, and the bytes that cannot go out do not hold the process.
      await until(() => !alive(program));
    } finally {
      if (alive(program)) process.kill(program, "SIGKILL");
    }
    expect(alive(program)).toBe(false);
  });
});
