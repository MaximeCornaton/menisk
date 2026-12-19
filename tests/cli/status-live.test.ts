import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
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
    const screen = watch(machine.onScreen(["status"]));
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
    const screen = watch(machine.onScreen(["status"]));
    await until(() => screen.text().includes("suite"));
    screen.type(String.fromCharCode(3));
    await screen.ended();
    expect(screen.exit()).toBe(0);
    expect(screen.restored()).toBe(true);
    expect(screen.text()).toContain(ALTERNATE_OFF);
  });

  test("a termination signal gives the terminal back and ends with 143", async () => {
    const screen = watch(machine.onScreen(["status"]));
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

  test("a window of 40 columns gets no line wider than it", async () => {
    await aJobRuns();
    const screen = watch(machine.onScreen(["status"], { columns: 40, rows: 12 }));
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
  test("under a coding agent, even with a terminal", async () => {
    await aJobRuns();
    // The agent gives its pid to its commands: any live process stands for it.
    const screen = watch(
      machine.onScreen(["status"], { env: { CLAUDE_PID: String(process.pid) } }),
    );
    await screen.ended();
    expect(screen.exit()).toBe(0);
    expect(screen.text()).toContain("1 running");
    expect(screen.text()).not.toContain(ALTERNATE_ON);
  });

  test("with --json, and with TERM=dumb", async () => {
    const json = watch(machine.onScreen(["status", "--json"]));
    await json.ended();
    expect(json.exit()).toBe(0);
    expect(json.text()).not.toContain(ALTERNATE_ON);
    const dumb = watch(machine.onScreen(["status"], { env: { TERM: "dumb" } }));
    await dumb.ended();
    expect(dumb.exit()).toBe(0);
    expect(dumb.text()).not.toContain(ALTERNATE_ON);
  });

  test("through a pipe it is the text it always was", async () => {
    const { output, code } = await machine.result(machine.menisk("status"));
    expect(code).toBe(0);
    expect(output.split("\n")[0]).toBe("Idle. Nothing runs and nothing waits.");
    expect(output).toContain("Large jobs: up to ");
    expect(output).not.toContain(ESC);
  });
});
