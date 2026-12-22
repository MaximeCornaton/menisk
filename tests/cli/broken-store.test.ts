import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { closeSync, mkdirSync, openSync, writeSync } from "node:fs";
import { join } from "node:path";
import { SH } from "../children.ts";
import { unwritable } from "../unwritable.ts";
import { MENISK, TestMachine } from "./machine.ts";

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
const broken: Record<string, () => () => void> = {
  "a read-only folder (the sandbox of an agent)": () => unwritable(folder, "folder"),
  "a read-only file": () => unwritable(join(folder, "queue.db"), "file"),
  "a file that is not a database": damagedWith(0),
  "a file damaged after its header": damagedWith(4096),
  "a file with one page damaged": damagedWith(4096, 4096),
};

/** A job has run: the queue exists, as it does after any earlier use. */
async function oneJob() {
  const first = await machine.result(machine.menisk("run", "--", "echo", "first"));
  expect([first.output, first.code]).toEqual(["first\n", 0]);
}

describe.each(Object.entries(broken))("the queue is %s", (name, spoil) => {
  test("the command runs beside the queue, with one line, and its own code", async () => {
    await oneJob();
    undo = spoil();
    const { output, errors, code } = await machine.result(
      machine.menisk("run", "--", SH, "-c", "echo ran; exit 3"),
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
    expect(errors).toMatch(/the queue cannot be used/);
    expect(code).not.toBe(0);
  });
});
