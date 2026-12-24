import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  closeSync,
  mkdirSync,
  openSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { join } from "node:path";
import { EXIT_CODES } from "../../src/domain/exit-codes.ts";
import { SH } from "../children.ts";
import { unwritable } from "../denied.ts";
import { POSIX_MODES } from "../platform.ts";
import { MAIN, MENISK, TestMachine } from "./machine.ts";

const RULES = [
  {
    class: "suite",
    why: "reason",
    match: "^bun test$",
    cost: 1,
    timeout: 5,
    cached: false,
    refused: "unless-allowed",
  },
];

let machine: TestMachine;
let folder: string;
/** Puts back what a test made unwritable, so that the machine can be removed. */
let undo: () => void;
beforeEach(() => {
  machine = new TestMachine(RULES);
  folder = join(machine.home, ".menisk");
  undo = () => {};
});
afterEach(async () => {
  undo();
  await machine.stop();
});

/** The damage a file takes after a first job has made it: here, not before. */
const damaged = (at: number, length = 32768) => {
  const file = openSync(join(folder, "queue.db"), "r+");
  writeSync(file, Buffer.alloc(length, 7), 0, length, at);
  closeSync(file);
};
/** Each way a queue is spoiled gives what puts it back, which most do not need. */
const NOTHING_TO_UNDO = () => {};
const damagedWith = (at: number, length?: number) => () => {
  damaged(at, length);
  return NOTHING_TO_UNDO;
};
/** What is said of a queue that the system refuses to have written. */
const REFUSED = ": cannot be written";
/** Each way a queue is spoiled, and what the sentence about it then says of why. */
const broken: Record<string, { spoil: () => () => void; why: string }> = {
  "a read-only folder (the sandbox of an agent)": {
    spoil: () => unwritable(folder, "folder"),
    why: REFUSED,
  },
  "a read-only file": {
    spoil: () => unwritable(join(folder, "queue.db"), "file"),
    why: REFUSED,
  },
  "a file that is not a database": { spoil: damagedWith(0), why: " (SQLITE_NOTADB)" },
  "a file damaged after its header": { spoil: damagedWith(4096), why: " (SQLITE_CORRUPT)" },
  "a file with one page damaged": { spoil: damagedWith(4096, 4096), why: " (SQLITE_CORRUPT)" },
};

/** What `menisk run` says of a queue it cannot use. */
const besideTheQueue = (why: string) =>
  `menisk: the queue cannot be used${why}, so the command runs beside the queue\n`;

/** A job has run: the queue exists, as it does after any earlier use. */
async function oneJob() {
  const first = await machine.result(machine.menisk("run", "--", "echo", "first"));
  expect([first.output, first.code]).toEqual(["first\n", 0]);
}

describe.each(Object.entries(broken))("the queue is %s", (name, { spoil, why }) => {
  test("the command runs beside the queue, with one line, and its own code", async () => {
    await oneJob();
    undo = spoil();
    const { output, errors, code } = await machine.result(
      machine.menisk("run", "--", SH, "-c", "echo ran; exit 3"),
    );
    expect([output, code]).toEqual(["ran\n", 3]);
    expect(errors).toBe(besideTheQueue(why));
  });

  // One page may hold what the hook never reads: only a damage it can meet is a doubt.
  test.skipIf(name.includes("one page"))(
    "the hook lets everything pass, without a word",
    async () => {
      await oneJob();
      undo = spoil();
      const input = JSON.stringify({
        cwd: machine.repository,
        tool_name: "Bash",
        tool_input: { command: "bun test" },
      });
      const passed = await machine.result(
        machine.start([...MENISK, "hook"], { input, env: { PATH: machine.pathWithMenisk() } }),
      );
      expect(passed).toEqual({ output: "", errors: "", code: 0 });
    },
  );
});

describe("a read-only folder with no queue yet (the sandbox of an agent on a machine where nothing ran)", () => {
  beforeEach(() => {
    mkdirSync(folder, { recursive: true });
    undo = unwritable(folder, "folder");
  });

  test("the hook lets everything pass, without a word", async () => {
    const input = JSON.stringify({
      cwd: machine.repository,
      tool_name: "Bash",
      tool_input: { command: "bun test" },
    });
    const passed = await machine.result(
      machine.start([...MENISK, "hook"], { input, env: { PATH: machine.pathWithMenisk() } }),
    );
    expect(passed).toEqual({ output: "", errors: "", code: 0 });
  });

  const READERS: Record<string, string[]> = {
    status: ["status"],
    "status --json": ["status", "--json"],
    history: ["history"],
    explain: ["explain", "--", "true"],
  };
  test.each(Object.entries(READERS))("%s says the queue cannot be used", async (_, args) => {
    const { errors, code } = await machine.result(machine.menisk(...args));
    expect(errors).toBe(`menisk: the queue cannot be used${REFUSED}\n`);
    expect(code).not.toBe(0);
  });
});

test("a queue folder that is a link to a disk that is not there: the command runs beside the queue", async () => {
  rmSync(folder, { recursive: true });
  symlinkSync(join(machine.home, "unplugged", "menisk"), folder);
  const { output, errors, code } = await machine.result(
    machine.menisk("run", "--", SH, "-c", "echo ran; exit 3"),
  );
  expect([output, code]).toEqual(["ran\n", 3]);
  expect(errors).toMatch(
    /^menisk: the queue cannot be used \(\w+\), so the command runs beside the queue\n$/,
  );
});

/** What stands where `~/.menisk` should be, so that nothing can lie in it: no rules file, and no queue can be made. */
const NO_FOLDER: Record<string, (folder: string) => void> = {
  "a plain file": (folder) => writeFileSync(folder, ""),
  "a link that goes round": (folder) => symlinkSync(folder, folder),
  "a link through a file": (folder) => {
    writeFileSync(`${folder}-file`, "");
    symlinkSync(join(`${folder}-file`, "menisk"), folder);
  },
};

describe.each(Object.entries(NO_FOLDER))("the queue folder is %s", (_, spoil) => {
  beforeEach(() => {
    rmSync(folder, { recursive: true });
    spoil(folder);
  });

  test("the command runs beside the queue, with one line, and its own code", async () => {
    const { output, errors, code } = await machine.result(
      machine.menisk("run", "--", SH, "-c", "echo ran; exit 3"),
    );
    expect([output, code]).toEqual(["ran\n", 3]);
    expect(errors).toMatch(
      /^menisk: the queue cannot be used \(\w+\), so the command runs beside the queue\n$/,
    );
  });

  // A plain file in place of the folder can be reached, and holds nothing: there is no queue there to read.
  test.each([["status"], ["history"]])(
    "%s answers in one line at most, never a stack",
    async (command) => {
      const { errors } = await machine.result(machine.menisk(command));
      expect(errors).toMatch(/^(menisk: the queue cannot be used \(\w+\)\n)?$/);
    },
  );
});

test.each([["status"], ["history"]])(
  "a queue folder that is a link that goes round: %s says the queue cannot be used, never an empty one",
  async (command) => {
    rmSync(folder, { recursive: true });
    symlinkSync(folder, folder);
    const { output, errors, code } = await machine.result(machine.menisk(command));
    expect([output, code]).toEqual(["", EXIT_CODES.forThePerson]);
    expect(errors).toMatch(/^menisk: the queue cannot be used \(\w+\)\n$/);
  },
);

test.skipIf(!POSIX_MODES)(
  "a queue folder that nobody may look into: its rules are said to be unreadable, in one line",
  async () => {
    if (process.getuid?.() === 0) return;
    chmodSync(folder, 0o000);
    undo = () => chmodSync(folder, 0o700);
    const { errors, code } = await machine.result(
      machine.menisk("run", "--", SH, "-c", "echo ran"),
    );
    expect(errors).toBe(`menisk: ${join(folder, "rules.json")} cannot be read (EACCES)\n`);
    expect(code).not.toBe(0);
    for (const command of ["status", "history"]) {
      const read = await machine.result(machine.menisk(command));
      expect(read.errors).toBe(`menisk: the queue cannot be used${REFUSED}\n`);
    }
  },
);

test("a statement left alive beside the door does not take the place of how a command ended", async () => {
  const preload = join(machine.home, "alive.ts");
  const helper = JSON.stringify(join(import.meta.dir, "..", "adapters", "alive-statements.ts"));
  writeFileSync(
    preload,
    `import { leaveStatementsAlive } from ${helper};\nleaveStatementsAlive();\n`,
  );
  const ended = await machine.result(
    machine.start([process.execPath, "--preload", preload, MAIN, "run", "--", SH, "-c", "exit 3"]),
  );
  expect(ended).toEqual({ output: "", errors: "", code: 3 });
});
