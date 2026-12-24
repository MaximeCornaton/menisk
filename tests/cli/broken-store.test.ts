import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { join } from "node:path";
import { MAIN, TestMachine } from "./machine.ts";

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
beforeEach(() => {
  machine = new TestMachine(RULES);
  folder = join(machine.home, ".menisk");
});
afterEach(async () => {
  // A link to a disk that is not there has no mode to give back.
  if (existsSync(folder)) chmodSync(folder, 0o700);
  await machine.stop();
});

/** The damage a file takes after a first job has made it: here, not before. */
const damaged = (at: number, length = 32768) => {
  const file = openSync(join(folder, "queue.db"), "r+");
  writeSync(file, Buffer.alloc(length, 7), 0, length, at);
  closeSync(file);
};
/** Damages every page of one table, its index included: what only the statements on that table meet. */
function damagedTable(table: string) {
  const db = new Database(join(folder, "queue.db"), { readonly: true });
  const size = db.query<{ page_size: number }, []>("pragma page_size").get()?.page_size ?? 0;
  const pages = db
    .query<{ rootpage: number }, [string]>("select rootpage from sqlite_master where tbl_name = ?")
    .all(table);
  db.close();
  for (const { rootpage } of pages) damaged((rootpage - 1) * size, size);
}
const broken = {
  "a read-only folder (the sandbox of an agent)": () => chmodSync(folder, 0o500),
  "a read-only file": () => chmodSync(join(folder, "queue.db"), 0o444),
  "a file that is not a database": () => damaged(0),
  "a file damaged after its header": () => damaged(4096),
  "a file with one page damaged": () => damaged(4096, 4096),
  "a file with one page damaged, of the refused heads": () => damagedTable("refused_head"),
};

/** A job has run: the queue exists, as it does after any earlier use. */
async function oneJob() {
  const first = await machine.result(machine.menisk("run", "--", "/bin/echo", "first"));
  expect([first.output, first.code]).toEqual(["first\n", 0]);
}

describe.each(Object.entries(broken))("the queue is %s", (name, spoil) => {
  test("the command runs beside the queue, with one line, and its own code", async () => {
    await oneJob();
    spoil();
    const { output, errors, code } = await machine.result(
      machine.menisk("run", "--", "/bin/sh", "-c", "echo ran; exit 3"),
    );
    expect([output, code]).toEqual(["ran\n", 3]);
    expect(errors).toMatch(
      /^menisk: the queue cannot be used \(\w+\), so the command runs beside the queue\n$/,
    );
  });

  // One page may hold what the hook never reads: only a damage it can meet is a doubt.
  test.skipIf(name.includes("one page"))(
    "the hook lets everything pass, without a word",
    async () => {
      await oneJob();
      spoil();
      const input = JSON.stringify({
        cwd: machine.repository,
        tool_name: "Bash",
        tool_input: { command: "bun test" },
      });
      const bin = join(machine.home, "bin");
      mkdirSync(bin, { recursive: true });
      writeFileSync(join(bin, "menisk"), "#!/bin/sh\n", { mode: 0o755 });
      const passed = await machine.result(
        machine.start([MAIN, "hook"], { input, env: { PATH: `${bin}:${process.env.PATH}` } }),
      );
      expect(passed).toEqual({ output: "", errors: "", code: 0 });
    },
  );
});

/** A line whose variable asks the digest of the machine, which has no key here and cannot make one. */
const WITH_VARIABLE = ["env", "NODE_ENV=fake", "/bin/sh", "-c", "echo ran; exit 3"];
const HOOKED_WITH_VARIABLE = ["env NODE_ENV=fake npx tsc", "npx tsc; env NODE_ENV=fake npx jest"];

describe.each([
  ["beside a queue", oneJob],
  ["with no queue yet", async () => {}],
])("a read-only folder with no key, %s, and a line with a variable", (_, earlier) => {
  beforeEach(async () => {
    await earlier();
    mkdirSync(folder, { recursive: true });
    chmodSync(folder, 0o500);
  });

  test("the command runs beside the queue, with one line, and its own code", async () => {
    const { output, errors, code } = await machine.result(
      machine.menisk("run", "--", ...WITH_VARIABLE),
    );
    expect([output, code]).toEqual(["ran\n", 3]);
    expect(errors).toMatch(
      /^menisk: the key that hides secrets cannot be used \(\w+\), so the command runs beside the queue\n$/,
    );
  });

  test.each(HOOKED_WITH_VARIABLE)("the hook lets it pass, without a word: %s", async (command) => {
    const input = JSON.stringify({
      cwd: machine.repository,
      tool_name: "Bash",
      tool_input: { command },
    });
    const passed = await machine.result(machine.start([MAIN, "hook"], { input }));
    expect(passed).toEqual({ output: "", errors: "", code: 0 });
  });

  // The key is not what `explain` fails on: it says what it says of a line with no variable.
  test("explain says of it what it says of a line with none", async () => {
    const explain = (...command: string[]) =>
      machine.result(machine.menisk("explain", "--", ...command));
    const plain = await explain("true");
    const given = await explain("env", "NODE_ENV=fake", "true");
    expect([given.code, given.errors]).toEqual([plain.code, plain.errors]);
    expect(given.errors).not.toContain("digest.key");
  });
});

describe("a read-only folder with no queue yet (the sandbox of an agent on a machine where nothing ran)", () => {
  beforeEach(() => {
    mkdirSync(folder, { recursive: true });
    chmodSync(folder, 0o500);
  });

  test("the hook lets everything pass, without a word", async () => {
    const input = JSON.stringify({
      cwd: machine.repository,
      tool_name: "Bash",
      tool_input: { command: "bun test" },
    });
    const bin = join(machine.home, "bin");
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, "menisk"), "#!/bin/sh\n", { mode: 0o755 });
    const passed = await machine.result(
      machine.start([MAIN, "hook"], { input, env: { PATH: `${bin}:${process.env.PATH}` } }),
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
    expect(errors).toMatch(/the queue cannot be used/);
    expect(code).not.toBe(0);
  });
});

test("a queue folder that is a link to a disk that is not there: the command runs beside the queue", async () => {
  rmSync(folder, { recursive: true });
  symlinkSync(join(machine.home, "unplugged", "menisk"), folder);
  const { output, errors, code } = await machine.result(
    machine.menisk("run", "--", "/bin/sh", "-c", "echo ran; exit 3"),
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
      machine.menisk("run", "--", "/bin/sh", "-c", "echo ran; exit 3"),
    );
    expect([output, code]).toEqual(["ran\n", 3]);
    expect(errors).toMatch(
      /^menisk: the queue cannot be used \(\w+\), so the command runs beside the queue\n$/,
    );
  });

  test.each([["status"], ["history"]])(
    "%s answers in one line at most, never a stack",
    async (command) => {
      const { errors } = await machine.result(machine.menisk(command));
      expect(errors).toMatch(/^(menisk: the queue cannot be used \(\w+\)\n)?$/);
    },
  );
});

test("a queue folder that nobody may look into: its rules are said to be unreadable, in one line", async () => {
  if (process.getuid?.() === 0) return;
  chmodSync(folder, 0o000);
  const { errors, code } = await machine.result(machine.menisk("run", "--", "/bin/echo", "ran"));
  expect(errors).toBe(`menisk: ${join(folder, "rules.json")} cannot be read (EACCES)\n`);
  expect(code).not.toBe(0);
  for (const command of ["status", "history"]) {
    const read = await machine.result(machine.menisk(command));
    expect(read.errors).toMatch(/^menisk: the queue cannot be used \(EACCES\)\n$/);
  }
});

test("a statement left alive beside the door does not take the place of how a command ended", async () => {
  const preload = join(machine.home, "alive.ts");
  const helper = JSON.stringify(join(import.meta.dir, "..", "adapters", "alive-statements.ts"));
  writeFileSync(
    preload,
    `import { leaveStatementsAlive } from ${helper};\nleaveStatementsAlive();\n`,
  );
  const ended = await machine.result(
    machine.start([
      process.execPath,
      "--preload",
      preload,
      MAIN,
      "run",
      "--",
      "/bin/sh",
      "-c",
      "exit 3",
    ]),
  );
  expect(ended).toEqual({ output: "", errors: "", code: 3 });
});
