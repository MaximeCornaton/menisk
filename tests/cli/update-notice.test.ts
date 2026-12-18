import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { version } from "../../package.json";
import { CHECK_EVERY } from "../../src/domain/update-check.ts";
import { MAIN, TestMachine } from "./machine.ts";

setDefaultTimeout(60_000);

let machine: TestMachine;
let release: string;
beforeEach(() => {
  machine = new TestMachine();
  release = join(machine.home, "release");
  mkdirSync(release);
  say("0.3.0");
});
afterEach(() => machine.stop());

const say = (number: string) => writeFileSync(join(release, "VERSION"), `${number}\n`);
const LINE = (latest: string) => `menisk ${latest} is out (you have ${version}): menisk update`;

/** `menisk status` with the release folder of this test, or with the environment given. */
async function status(env: Record<string, string> = {}, ...args: string[]) {
  const child = machine.start([process.execPath, "--no-env-file", MAIN, "status", ...args], {
    env: { MENISK_BASE_URL: `file://${release}`, MENISK_NO_UPDATE_CHECK: "", ...env },
  });
  return machine.result(child);
}

/** Pretends the last question was asked this long ago. */
function asked(agoMs: number) {
  const db = new Database(join(machine.home, ".menisk", "queue.db"));
  db.run("update update_check set asked_at = asked_at - ?", [agoMs]);
  db.close();
}

function rows(): number | undefined {
  const db = new Database(join(machine.home, ".menisk", "queue.db"), { readonly: true });
  try {
    return db.query<{ n: number }, []>("select count(*) as n from update_check").get()?.n;
  } catch {
    return undefined;
  } finally {
    db.close();
  }
}

describe("the notice of menisk status", () => {
  test("one line, last, when a newer version is out", async () => {
    const { output, errors, code } = await status();
    expect([errors, code]).toEqual(["", 0]);
    expect(output.trimEnd().split("\n").at(-1)).toBe(LINE("0.3.0"));
  });

  test("it is in the json too", async () => {
    const { output } = await status({}, "--json");
    expect(JSON.parse(output).update).toBe(LINE("0.3.0"));
  });

  test("nothing when the version is the latest or newer than it", async () => {
    say(version);
    expect((await status()).output).not.toContain("is out");
    asked(CHECK_EVERY);
    say("0.0.1");
    expect((await status()).output).not.toContain("is out");
  });

  test("it asks once a day: the second status tells what the first learned, and does not ask", async () => {
    expect((await status()).output).toContain(LINE("0.3.0"));
    say("0.4.0");
    expect((await status()).output).toContain(LINE("0.3.0"));
    asked(CHECK_EVERY - 60_000);
    expect((await status()).output).toContain(LINE("0.3.0"));
    asked(60_000);
    expect((await status()).output).toContain(LINE("0.4.0"));
  });

  test("a question that fails is silent, and is repeated the next day, not at the next status", async () => {
    rmSync(join(release, "VERSION"));
    const first = await status();
    expect([first.errors, first.code]).toEqual(["", 0]);
    expect(first.output).not.toContain("is out");
    say("0.3.0");
    expect((await status()).output).not.toContain("is out");
    asked(CHECK_EVERY);
    expect((await status()).output).toContain(LINE("0.3.0"));
  });

  test("an address that is http is no question, and no noise", async () => {
    const { output, errors, code } = await status({
      MENISK_BASE_URL: "http://127.0.0.1:1/release",
    });
    expect([errors, code]).toEqual(["", 0]);
    expect(output).not.toContain("is out");
  });

  test("MENISK_NO_UPDATE_CHECK turns it off: no line, no question, nothing kept", async () => {
    const { output } = await status({
      MENISK_BASE_URL: `file://${release}`,
      MENISK_NO_UPDATE_CHECK: "1",
    });
    expect(output).not.toContain("is out");
    expect(rows()).toBeUndefined();
  });

  test("only status asks: a job and the hook of an agent leave no question behind", async () => {
    const env = { MENISK_BASE_URL: `file://${release}`, MENISK_NO_UPDATE_CHECK: "" };
    const main = MAIN;
    const ran = await machine.result(
      machine.start([process.execPath, "--no-env-file", main, "run", "--", "true"], { env }),
    );
    expect(ran.code).toBe(0);
    expect(ran.output + ran.errors).not.toContain("is out");
    const hook = machine.start([process.execPath, "--no-env-file", main, "hook"], {
      env,
      input: JSON.stringify({
        cwd: machine.repository,
        tool_name: "Bash",
        tool_input: { command: "true" },
      }),
    });
    expect((await machine.result(hook)).output).not.toContain("is out");
    expect(rows()).toBeUndefined();
    await status();
    expect(rows()).toBe(1);
  });
});
