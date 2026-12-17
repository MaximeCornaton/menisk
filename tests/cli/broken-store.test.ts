import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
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
afterEach(() => {
  chmodSync(folder, 0o700);
  machine.stop();
});

const broken = {
  "a read-only folder (the sandbox of an agent)": () => chmodSync(folder, 0o500),
  "a file that is not a database": () => writeFileSync(join(folder, "queue.db"), "not a database"),
  "a corrupt file": () => writeFileSync(join(folder, "queue.db"), Buffer.alloc(8192, 7)),
};

describe.each(Object.entries(broken))("the queue is %s", (_name, spoil) => {
  test("the command runs beside the queue, with one line, and its own code", async () => {
    spoil();
    const { output, errors, code } = await machine.result(
      machine.menisk("run", "--", "/bin/sh", "-c", "echo ran; exit 3"),
    );
    expect([output, code]).toEqual(["ran\n", 3]);
    expect(errors).toMatch(
      /^menisk: the queue cannot be used \(\w+\), so the command runs beside the queue\n$/,
    );
  });

  test("the hook lets everything pass, without a word", async () => {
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
  });
});
