import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { COMMANDS } from "../../src/cli/commands.ts";
import { minorsAfterThisOne } from "../support.ts";
import { HAS_TERMINAL_TOOL, TestMachine } from "./machine.ts";
import { ask, READERS } from "./readers.ts";

setDefaultTimeout(60_000);

/**
 * The commands that make `~/.menisk/queue.db`, or run what makes it: a job is queued by `run`, its guard is
 * started by `run`, and the others change what the program is or leaves of it. No other command makes the queue.
 */
const WRITERS = ["run", "__guard", "install", "update", "uninstall"];

let machine: TestMachine;
let release: string;
beforeEach(() => {
  machine = new TestMachine();
  release = join(machine.home, "release");
  mkdirSync(release);
  writeFileSync(join(release, "VERSION"), `${minorsAfterThisOne(1)}\n`);
});
afterEach(() => machine.stop());

/** The update check is on, and asks a folder of the machine, never the network. */
const checkOn = () => ({ MENISK_NO_UPDATE_CHECK: "", MENISK_BASE_URL: `file://${release}` });

describe("which commands make the queue", () => {
  test("every command is one that makes it or one that never does, and a new one must say which", () => {
    const readers = new Set(Object.values(READERS).map(({ args: [command] }) => command));
    expect([...readers, ...WRITERS].sort()).toEqual(Object.keys(COMMANDS).sort());
  });

  for (const [name, way] of Object.entries(READERS)) {
    test.skipIf(way.person === true && !HAS_TERMINAL_TOOL)(
      `${name} on a machine with no queue makes none, the update check being on`,
      async () => {
        expect((await machine.result(ask(machine, way, checkOn()))).code).toBe(0);
        expect(existsSync(join(machine.home, ".menisk", "queue.db"))).toBe(false);
      },
    );
  }
});
