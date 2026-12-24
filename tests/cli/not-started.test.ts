import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import {
  chmodSync,
  mkdirSync,
  realpathSync,
  renameSync,
  rmdirSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { present } from "../../src/domain/present.ts";
import { until } from "../until.ts";
import { MAIN, TestMachine } from "./machine.ts";

// These tests run real processes, on a machine that may be busy.
setDefaultTimeout(60_000);

/** Root enters every folder. */
const IS_ROOT = process.getuid?.() === 0;

let machine: TestMachine;
beforeEach(() => {
  machine = new TestMachine();
});
afterEach(() => machine.stop());

const notStarted = (why: string) => `menisk: the command was not started: ${why}\n`;
/** What the queue keeps once a run ended: no place held, and one row of history. */
const settled = () => ({
  places: machine.rows("select id from job"),
  history: machine.rows("select outcome from history where task like '%marker%'"),
});
const SETTLED = { places: [], history: [{ outcome: "failed" }] };

/** A job that waits behind another, whose folder `lose` takes away before its turn comes. */
async function waitsThenLoses(lose: (folder: string) => void) {
  const gate = `${machine.log}.gate`;
  const holder = machine.menisk(
    "run",
    "--cost",
    "1000",
    "--",
    "/bin/sh",
    "-c",
    `echo held >> $LOG; while [ ! -e ${gate} ]; do sleep 0.05; done`,
  );
  await until(() => machine.logged().length === 1);
  const folder = join(machine.repository, "leaves");
  mkdirSync(folder);
  // As the system spells it: the one a program reads as its own.
  const spelled = realpathSync(folder);
  const waiter = machine.meniskIn(
    folder,
    "run",
    "--cost",
    "1000",
    "--",
    "/bin/sh",
    "-c",
    "echo marker >> $LOG",
  );
  await until(() => machine.rows("select id from job").length === 2);
  lose(folder);
  writeFileSync(gate, "");
  const [, ended] = await Promise.all([machine.result(holder), machine.result(waiter)]);
  // The first line is the wait line, the reason of which depends on the machine.
  const [wait, ...after] = ended.errors.split(/(?<=\n)/);
  expect(wait).toStartWith("menisk: waiting, ");
  expect(machine.logged()).toEqual(["held"]);
  return { code: ended.code, said: after.join(""), folder: spelled };
}

describe("a folder lost during the wait is said in one line", () => {
  test.each([
    ["deleted", (folder: string) => rmdirSync(folder)],
    ["moved", (folder: string) => renameSync(folder, `${folder}-moved`)],
  ])("%s", async (_name, lose) => {
    const { code, said, folder } = await waitsThenLoses(lose);
    expect(said).toBe(notStarted(`the folder ${folder} is gone`));
    expect(code).toBe(1);
    expect(settled()).toEqual(SETTLED);
  });

  test.skipIf(IS_ROOT)("that cannot be entered", async () => {
    let shut = "";
    try {
      const { code, said, folder } = await waitsThenLoses((folder) => {
        shut = folder;
        chmodSync(folder, 0o000);
      });
      expect(said).toBe(notStarted(`the folder ${folder} cannot be entered`));
      expect(code).toBe(1);
      expect(settled()).toEqual(SETTLED);
    } finally {
      if (shut) chmodSync(shut, 0o755);
    }
  });
});

describe("a program that cannot be started, where no nice says it", () => {
  /** A path with git and nothing else, or with a `nice` of its own. */
  function pathWith(nice?: string): string {
    const bin = join(machine.home, "bin");
    mkdirSync(bin);
    symlinkSync(present(Bun.which("git") ?? undefined, "git"), join(bin, "git"));
    if (nice !== undefined) writeFileSync(join(bin, "nice"), nice, { mode: 0o755 });
    return bin;
  }
  const runWith = (PATH: string, program: string) =>
    machine.result(
      machine.start(
        [process.execPath, "--no-env-file", "--config=/dev/null", MAIN, "run", "--", program],
        { env: { PATH } },
      ),
    );
  const BAD_INTERPRETER = "#!/nonexistent/interpreter\n";
  const held = () => machine.rows("select id from job");

  test.each([
    ["not there", "marker-absent", undefined, "is not found", 127],
    ["a path that is not there", "./marker-absent", undefined, "is not found", 127],
    ["not executable", "./marker-shut", "x\n", "cannot be run (EACCES)", 126],
    ["without its interpreter", "./marker-lost", BAD_INTERPRETER, "cannot be run (ENOENT)", 126],
  ])("%s", async (_name, program, content, why, code) => {
    if (content !== undefined) {
      const mode = content === BAD_INTERPRETER ? 0o755 : 0o644;
      writeFileSync(join(machine.repository, program), content, { mode });
    }
    const ended = await runWith(pathWith(), program);
    expect(ended).toEqual({ output: "", errors: notStarted(`${program} ${why}`), code });
    expect(settled()).toEqual(SETTLED);
  });

  test("a nice that cannot start is named", async () => {
    const PATH = pathWith(BAD_INTERPRETER);
    const ended = await runWith(PATH, "marker");
    const nice = join(PATH, "nice");
    expect(ended.errors).toBe(notStarted(`${nice} cannot be run (ENOENT)`));
    expect(ended.code).toBe(126);
    expect(held()).toEqual([]);
  });
});
