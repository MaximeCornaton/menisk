import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  mkdirSync,
  realpathSync,
  renameSync,
  rmdirSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { getPriority } from "node:os";
import { delimiter, join } from "node:path";
import { present } from "../../src/domain/present.ts";
import { until } from "../until.ts";
import { HAS_TERMINAL_TOOL, MAIN, TestMachine, untilThere } from "./machine.ts";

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
/** Menisk from the sources, started by the runtime itself: with no path and no shell. */
const FROM_SOURCES = [process.execPath, "--no-env-file", "--config=/dev/null", MAIN];
const held = () => machine.rows("select id from job");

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
    `echo held >> $LOG; ${untilThere(gate)}`,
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
    [
      "replaced by a file",
      (folder: string) => {
        rmdirSync(folder);
        writeFileSync(folder, "");
      },
    ],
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

describe("a program that cannot be started is said by Menisk", () => {
  /** A path with git and nothing else, or with a `nice` of its own. */
  function pathWith(nice?: string): string {
    const bin = join(machine.home, "bin");
    mkdirSync(bin);
    symlinkSync(present(Bun.which("git") ?? undefined, "git"), join(bin, "git"));
    if (nice !== undefined) writeFileSync(join(bin, "nice"), nice, { mode: 0o755 });
    return bin;
  }
  /** `menisk run` that needs nothing of the path. */
  const RUN = [...FROM_SOURCES, "run", "--"];
  const runWith = (PATH: string, ...command: string[]) =>
    machine.result(machine.start([...RUN, ...command], { env: { PATH } }));
  const LOST_INTERPRETER = "#!/nonexistent/interpreter\n";
  /** One that is there and that nobody may run. */
  const SHUT_INTERPRETER = "#!/dev/null\n";
  const isScript = (content: string | undefined) => content?.startsWith("#!") === true;
  const held = () => machine.rows("select id from job");

  const CASES = [
    ["not there", "marker-absent", undefined, "is not found", 127],
    ["a path that is not there", "./marker-absent", undefined, "is not found", 127],
    ["not executable", "./marker-shut", "x\n", "cannot be run (EACCES)", 126],
    ["without its interpreter", "./marker-lost", LOST_INTERPRETER, "cannot be run (ENOENT)", 126],
    ["its interpreter shut", "./marker-barred", SHUT_INTERPRETER, "cannot be run (EACCES)", 126],
  ] as const;
  function written(program: string, content: string | undefined): void {
    if (content === undefined) return;
    const mode = isScript(content) ? 0o755 : 0o644;
    writeFileSync(join(machine.repository, program), content, { mode });
  }

  test.each(CASES)("%s", async (_name, program, content, why, code) => {
    written(program, content);
    const ended = await runWith(pathWith(), program);
    expect(ended).toEqual({ output: "", errors: notStarted(`${program} ${why}`), code });
    expect(settled()).toEqual(SETTLED);
  });

  /** The path of `pathWith`, with the `nice` of the system in it too. */
  function pathWithSystemNice(): string {
    const bin = pathWith();
    symlinkSync(present(Bun.which("nice") ?? undefined, "nice"), join(bin, "nice"));
    return bin;
  }

  // A script whose interpreter is the fault is one `nice` finds and starts: it is left to say it.
  test.each(CASES.filter(([, , content]) => !isScript(content)))(
    "%s, with a nice in the path, in Menisk's words",
    async (_name, program, content, why, code) => {
      written(program, content);
      const ended = await runWith(pathWithSystemNice(), program);
      expect(ended).toEqual({ output: "", errors: notStarted(`${program} ${why}`), code });
      expect(settled()).toEqual(SETTLED);
    },
  );

  // Each system's `nice` has words of its own: one of the test stands for them, and what it says is not Menisk's.
  test("without its interpreter, with a nice in the path, is left to nice to say", async () => {
    written("./marker-lost", LOST_INTERPRETER);
    const said = "the words of this nice";
    const ended = await runWith(
      pathWith(`#!/bin/sh\necho '${said}' >&2\nexit 127\n`),
      "./marker-lost",
    );
    expect(ended).toEqual({ output: "", errors: `${said}\n`, code: 127 });
    expect(settled()).toEqual(SETTLED);
  });

  test.each([
    ["missing", LOST_INTERPRETER, 127],
    ["shut", SHUT_INTERPRETER, 126],
  ])(
    "an interpreter that is %s: the nice of the system names the script",
    async (_name, content, code) => {
      written("./marker-script", content);
      const ended = await runWith(pathWithSystemNice(), "./marker-script");
      expect(ended.errors).toContain("./marker-script");
      expect(ended.errors).not.toContain("menisk:");
      expect([ended.output, ended.code]).toEqual(["", code]);
      expect(settled()).toEqual(SETTLED);
    },
  );

  test.each([
    ["by its name, in an empty entry of the path", "marker", delimiter],
    ["by a path from its folder", "./marker", ""],
  ])("a program nice finds runs below the screen: %s", async (_name, program, entry) => {
    const script = '#!/bin/sh\n/bin/ps -o nice= -p $$ >> "$LOG"\n';
    writeFileSync(join(machine.repository, "marker"), script, { mode: 0o755 });
    const PATH = `${pathWithSystemNice()}${entry}`;
    const ended = await machine.result(
      machine.start([...RUN, program], { env: { PATH, LOG: machine.log } }),
    );
    expect(ended.code).toBe(0);
    expect(machine.logged().map(Number)).toEqual([getPriority() + 10]);
  });

  // With no queue, the run itself starts the command, and no guard does.
  test.each(CASES)("%s, beside the queue", async (_name, program, content, why, code) => {
    written(program, content);
    writeFileSync(join(machine.home, ".menisk", "queue.db"), "not a database");
    const ended = await runWith(pathWith(), program);
    expect(ended.errors).toEndWith(
      `so the command runs beside the queue\n${notStarted(`${program} ${why}`)}`,
    );
    expect([ended.output, ended.code]).toEqual(["", code]);
  });

  describe("by its name in the path", () => {
    const SHUT = { content: "x\n", mode: 0o644 };
    const LOST = { content: LOST_INTERPRETER, mode: 0o755 };
    /** Folders for the path, each with a file of the name `marker`. */
    function folders(...files: { content: string; mode: number }[]): string[] {
      return files.map(({ content, mode }, index) => {
        const folder = join(machine.repository, `tools-${index}`);
        mkdirSync(folder);
        writeFileSync(join(folder, "marker"), content, { mode });
        return folder;
      });
    }

    test.each([
      ["not executable", [SHUT], "EACCES"],
      ["not executable, then without its interpreter", [SHUT, LOST], "ENOENT"],
    ])("%s", async (_name, files, code) => {
      const PATH = [pathWith(), ...folders(...files)].join(delimiter);
      const ended = await runWith(PATH, "marker");
      const errors = notStarted(`marker cannot be run (${code})`);
      expect(ended).toEqual({ output: "", errors, code: 126 });
      expect(settled()).toEqual(SETTLED);
    });

    test("an empty entry is no folder", async () => {
      writeFileSync(join(machine.repository, "marker"), "#!/bin/sh\n", { mode: 0o755 });
      const ended = await runWith(`${pathWith()}${delimiter}`, "marker");
      expect(ended).toEqual({ output: "", errors: notStarted("marker is not found"), code: 127 });
    });
  });

  test("a folder of the path that has the name of the program is not the program", async () => {
    const PATH = pathWith();
    mkdirSync(join(PATH, "marker"));
    const ended = await runWith(PATH, "marker");
    expect(ended).toEqual({ output: "", errors: notStarted("marker is not found"), code: 127 });
  });

  test("inside another job, which goes on", async () => {
    const inner = `${RUN.map((word) => `'${word}'`).join(" ")} marker-absent; echo "ended $?" >> $LOG`;
    const ended = await runWith(pathWith(), "/bin/sh", "-c", inner);
    expect(ended).toEqual({
      output: "",
      errors: notStarted("marker-absent is not found"),
      code: 0,
    });
    expect(machine.logged()).toEqual(["ended 127"]);
    expect(held()).toEqual([]);
  });

  test.skipIf(!HAS_TERMINAL_TOOL)("at a terminal", async () => {
    const ended = await machine.result(
      machine.inTerminalRunning([...RUN, "marker-absent"], { PATH: pathWith() }),
    );
    expect(ended.output).toContain("the command was not started: marker-absent is not found");
    expect(settled()).toEqual(SETTLED);
  });

  test("a nice that cannot start is named", async () => {
    const PATH = pathWith(LOST_INTERPRETER);
    const ended = await runWith(PATH, "/bin/sh");
    const nice = join(PATH, "nice");
    expect(ended.errors).toBe(notStarted(`${nice} cannot be run (ENOENT)`));
    expect(ended.code).toBe(126);
    expect(held()).toEqual([]);
  });
});

describe("menisk typed in a folder already lost says it in one line", () => {
  /** Runs menisk in a folder that `lose` (a line of the shell) takes away between its `cd` and the start. */
  function meniskWhereLost(lose: string, ...args: string[]) {
    const folder = join(machine.repository, "leaves");
    mkdirSync(folder);
    const enter = `cd "$0" && ${lose} && exec "$@"`;
    return machine.result(
      machine.start(["/bin/sh", "-c", enter, folder, ...FROM_SOURCES, ...args]),
    );
  }
  const ACTS = [["run"], ["explain"]] as const;
  const said = (state: string) => notStarted(`the folder it was called from ${state}`);

  test.each(ACTS)("deleted: %s", async (act) => {
    const ended = await meniskWhereLost('rmdir "$0"', act, "--", "marker");
    expect(ended).toEqual({ output: "", errors: said("is gone"), code: 1 });
    expect(held()).toEqual([]);
  });

  // Only macOS refuses to name a folder that is shut: Linux names it, and nothing is lost there.
  test.skipIf(IS_ROOT || process.platform !== "darwin").each(ACTS)("shut: %s", async (act) => {
    try {
      const ended = await meniskWhereLost('chmod 000 "$0"', act, "--", "marker");
      expect(ended).toEqual({ output: "", errors: said("cannot be entered"), code: 1 });
      expect(held()).toEqual([]);
    } finally {
      chmodSync(join(machine.repository, "leaves"), 0o755);
    }
  });
});
