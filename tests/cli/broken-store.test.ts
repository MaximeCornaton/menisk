import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { chmodSync, closeSync, mkdirSync, openSync, writeFileSync, writeSync } from "node:fs";
import { join } from "node:path";
import { MAIN, TestMachine } from "./machine.ts";

setDefaultTimeout(60_000);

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
  chmodSync(folder, 0o700);
  await machine.stop();
});

/** The damage a file takes after a first job has made it: here, not before. */
const damaged = (at: number, length = 32768) => {
  const file = openSync(join(folder, "queue.db"), "r+");
  writeSync(file, Buffer.alloc(length, 7), 0, length, at);
  closeSync(file);
};
const broken = {
  "a read-only folder (the sandbox of an agent)": () => chmodSync(folder, 0o500),
  "a read-only file": () => chmodSync(join(folder, "queue.db"), 0o444),
  "a file that is not a database": () => damaged(0),
  "a file damaged after its header": () => damaged(4096),
  "a file with one page damaged": () => damaged(4096, 4096),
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
      /^menisk: the queue cannot be used \(\w+\), so the command runs beside the queue\n$/,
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
