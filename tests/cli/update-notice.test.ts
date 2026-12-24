import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { version } from "../../package.json";
import { QueueStore } from "../../src/adapters/queue-store.ts";
import { parseJson } from "../../src/domain/json.ts";
import { CHECK_EVERY } from "../../src/domain/update-check.ts";
import { inAct, jsonAt, minorsAfterThisOne, simulatedProcess, storedJobs } from "../support.ts";
import { MAIN, TestMachine } from "./machine.ts";

/** A version above the one of this program, whatever it is: the next minor. */
const NEWER = minorsAfterThisOne(1);
/** A version after NEWER, for a release that came out the next day. */
const LATER = minorsAfterThisOne(2);

let machine: TestMachine;
let release: string;
beforeEach(() => {
  machine = new TestMachine();
  release = join(machine.home, "release");
  mkdirSync(release);
  say(NEWER);
  // The memo is kept in a queue that is there: `menisk run` makes it, and a status never does.
  const queue = new QueueStore(join(machine.home, ".menisk", "queue.db"), simulatedProcess());
  inAct(queue, () => storedJobs(queue));
  queue.close();
});
afterEach(() => machine.stop());

const say = (number: string) => writeFileSync(join(release, "VERSION"), `${number}\n`);
const LINE = (latest: string) => `menisk ${latest} is out (you have ${version}): menisk update`;

const environment = (env: Record<string, string>): Record<string, string | undefined> => ({
  ...process.env,
  HOME: machine.home,
  MENISK_JOB: undefined,
  MENISK_BASE_URL: `file://${release}`,
  MENISK_NO_UPDATE_CHECK: "",
  ...env,
});

/** `menisk status` as a person runs it: on a terminal. */
async function atTerminal(env: Record<string, string> = {}, ...args: string[]) {
  let output = "";
  const child = Bun.spawn([process.execPath, "--no-env-file", MAIN, "status", ...args], {
    cwd: machine.repository,
    env: environment(env),
    terminal: {
      cols: 200,
      rows: 50,
      data: (_, bytes) => {
        output += new TextDecoder().decode(bytes);
      },
    },
  });
  const code = await child.exited;
  await Bun.sleep(20);
  // What a person reads: the words, whatever colour they come in.
  const colours = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g");
  return { output: output.replaceAll("\r\n", "\n").replace(colours, ""), code };
}

/** The same through pipes, as an agent runs it. */
function piped(env: Record<string, string> = {}, ...args: string[]) {
  return machine.result(
    machine.start([process.execPath, "--no-env-file", MAIN, "status", ...args], {
      env: { MENISK_BASE_URL: `file://${release}`, MENISK_NO_UPDATE_CHECK: "", ...env },
    }),
  );
}

/** Pretends the last question was asked this long ago. */
function asked(agoMs: number) {
  const db = new Database(join(machine.home, ".menisk", "queue.db"));
  db.run("update update_check set asked_at = asked_at - ?", [agoMs]);
  db.close();
}

/** The questions remembered; undefined while their table is not made, which the first question does. */
function questions(): number | undefined {
  const made = machine.rows("select 1 from sqlite_master where name = 'update_check'").length > 0;
  return made ? machine.rows("select id from update_check").length : undefined;
}

describe("the notice of menisk status, for a person at a terminal", () => {
  test("one line, last, when a newer version is out", async () => {
    const { output } = await atTerminal();
    expect(output.trimEnd().split("\n").at(-1)).toBe(LINE(NEWER));
  });

  test("nothing when the version is the latest or newer than it", async () => {
    say(version);
    expect((await atTerminal()).output).not.toContain("is out");
    asked(CHECK_EVERY);
    say("0.0.1");
    expect((await atTerminal()).output).not.toContain("is out");
  });

  test("it asks once a day: the second status tells what the first learned, and does not ask", async () => {
    expect((await atTerminal()).output).toContain(LINE(NEWER));
    say(LATER);
    expect((await atTerminal()).output).toContain(LINE(NEWER));
    asked(CHECK_EVERY - 60_000);
    expect((await atTerminal()).output).toContain(LINE(NEWER));
    asked(60_000);
    expect((await atTerminal()).output).toContain(LINE(LATER));
  });

  test("a question that fails is silent, and is repeated the next day, not at the next status", async () => {
    rmSync(join(release, "VERSION"));
    expect((await atTerminal()).output).not.toContain("is out");
    say(NEWER);
    expect((await atTerminal()).output).not.toContain("is out");
    asked(CHECK_EVERY);
    expect((await atTerminal()).output).toContain(LINE(NEWER));
  });

  test("an address that is http is no question, and no noise", async () => {
    const { output } = await atTerminal({ MENISK_BASE_URL: "http://127.0.0.1:1/release" });
    expect(output).not.toContain("is out");
    expect(output).not.toMatch(/error|http/i);
  });

  test("with no queue there is no check: nothing is asked, so nothing is told, and no queue is made", async () => {
    rmSync(join(machine.home, ".menisk"), { recursive: true });
    // A newer version is out and the question would be answered: a line would say so if it were asked.
    expect((await atTerminal()).output).not.toContain("is out");
    expect(existsSync(join(machine.home, ".menisk", "queue.db"))).toBe(false);
  });

  test("a question that cannot be written, as on a full disk, never hides the queue", async () => {
    const queue = new QueueStore(join(machine.home, ".menisk", "queue.db"), simulatedProcess());
    // The table is there and the question is due.
    inAct(queue, () => queue.saveUpdateCheck(0, null));
    queue.close();
    const db = new Database(join(machine.home, ".menisk", "queue.db"));
    db.run(
      "create trigger refuse before insert on update_check begin select raise(rollback, 'database or disk is full'); end",
    );
    db.close();
    const { output, code } = await atTerminal();
    expect(code).toBe(0);
    expect(output).toContain("Small jobs");
    expect(output).not.toContain("is out");
  });

  test("MENISK_NO_UPDATE_CHECK turns it off: no line, no question, nothing kept", async () => {
    const { output } = await atTerminal({ MENISK_NO_UPDATE_CHECK: "1" });
    expect(output).not.toContain("is out");
    expect(questions()).toBeUndefined();
  });
});

describe("what an agent gets: it reads status through a pipe", () => {
  test("no line and no question, whatever is out", async () => {
    const { output, errors, code } = await piped();
    expect([errors, code]).toEqual(["", 0]);
    expect(output).not.toMatch(/menisk update|is out/);
    expect(questions()).toBeUndefined();
  });

  test("it still never tells what a person was told: the remembered answer is not printed in text", async () => {
    await atTerminal();
    expect((await piped()).output).not.toContain("is out");
  });

  test("--json never asks, and carries only the remembered version, never the words of the line", async () => {
    const first = parseJson((await piped({}, "--json")).output);
    expect(jsonAt(first, "newerVersion")).toBeNull();
    expect(questions()).toBeUndefined();
    await atTerminal();
    const second = (await piped({}, "--json")).output;
    expect(jsonAt(parseJson(second), "newerVersion")).toBe(NEWER);
    expect(second).not.toContain("menisk update");
    // Even at a terminal, json is for a program: it does not ask.
    say("0.9.0");
    asked(CHECK_EVERY);
    expect(jsonAt(parseJson((await atTerminal({}, "--json")).output), "newerVersion")).toBe(NEWER);
  });

  test("a job and the hook leave no question behind", async () => {
    const env = { MENISK_BASE_URL: `file://${release}`, MENISK_NO_UPDATE_CHECK: "" };
    const ran = await machine.result(
      machine.start([process.execPath, "--no-env-file", MAIN, "run", "--", "true"], { env }),
    );
    expect(ran.code).toBe(0);
    expect(ran.output + ran.errors).not.toContain("is out");
    const hook = machine.start([process.execPath, "--no-env-file", MAIN, "hook"], {
      env,
      input: JSON.stringify({
        cwd: machine.repository,
        tool_name: "Bash",
        tool_input: { command: "true" },
      }),
    });
    expect((await machine.result(hook)).output).not.toContain("is out");
    expect(questions()).toBeUndefined();
    await atTerminal();
    expect(questions()).toBe(1);
  });
});
