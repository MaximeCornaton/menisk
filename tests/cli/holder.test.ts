import { afterEach, beforeEach, expect, test } from "bun:test";
import { join } from "node:path";
import { parseJson } from "../../src/domain/json.ts";
import { jsonAt } from "../support.ts";
import { MAIN, TestMachine } from "./machine.ts";

const HOLDS_MUCH = join(import.meta.dir, "holds-much-mark.ts");
const SENTENCE =
  'Outside the queue, "node" holds 19.5GB in 1 process (pid 2000000001), more than all the queue\'s jobs together. Menisk does not stop it: only whoever started it should.';

let machine: TestMachine;
beforeEach(() => {
  machine = new TestMachine([]);
});
afterEach(() => machine.stop());

const statusHeldBy = (holder: string, pressure: string, ...args: string[]) =>
  machine.result(
    machine.start([MAIN, "status", ...args], {
      env: {
        BUN_OPTIONS: `--preload=${HOLDS_MUCH}`,
        TOLD_PRESSURE: pressure,
        TOLD_HOLDER: holder,
      },
    }),
  );
const status = (pressure: string, ...args: string[]) => statusHeldBy("", pressure, ...args);

test("printed, a short machine says which program outside the queue holds most", async () => {
  const { output, code } = await status("warning");
  expect(code).toBe(0);
  expect(output.replaceAll(/\s+/g, " ")).toContain(SENTENCE);
  expect(output).not.toContain("/opt/homebrew");
});

test("--json tells the same facts, and no path", async () => {
  const { output } = await status("critical", "--json");
  expect(jsonAt(parseJson(output), "holder")).toEqual({
    name: "node",
    pid: 2_000_000_001,
    processes: 1,
    used: 19.5,
    system: false,
  });
  expect(output).not.toContain("/opt/homebrew");
});

test("a process of macOS is named with the figure of the system's tool, and said to be one", async () => {
  const printed = await statusHeldBy("macos", "warning");
  expect(printed.output.replaceAll(/\s+/g, " ")).toContain(
    '"fseventsd", a process of macOS, holds 19.5GB in 1 process (pid 2000000001)',
  );
  const { output } = await statusHeldBy("macos", "warning", "--json");
  expect(jsonAt(parseJson(output), "holder")).toMatchObject({ name: "fseventsd", system: true });
});

test("under no pressure nobody is named", async () => {
  expect((await status("normal")).output).not.toContain("Outside the queue");
  const { output } = await status("normal", "--json");
  expect(jsonAt(parseJson(output), "holder")).toBeNull();
});

test("a pressure that the system does not tell stops status, which names nobody", async () => {
  const { output, errors, code } = await status("unknown");
  expect(code).not.toBe(0);
  expect(errors).toContain("the memory pressure is not told");
  expect(output).not.toContain("Outside the queue");
});
