import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { COMMANDS, entry } from "../../src/cli/commands.ts";
import { HELP_GROUPS } from "../../src/cli/help.ts";
import { Exit } from "../../src/domain/exits.ts";
import { HAS_TERMINAL_TOOL, MAIN, TestMachine } from "./machine.ts";
import { ask, READERS, updateCheckOn } from "./readers.ts";

/**
 * The commands that make `~/.menisk/queue.db`, or run what makes it: a job is queued by `run`, its guard is
 * started by `run`, and the others change what the program is or leaves of it. No other command makes the queue,
 * but `mode` when it sets one (`mode.test.ts`): it only tells it here, among the readers.
 */
const WRITERS = ["run", "__guard", "install", "update", "uninstall"];

let machine: TestMachine;
let checkOn: Record<string, string>;
beforeEach(() => {
  machine = new TestMachine();
  checkOn = updateCheckOn(machine);
});
afterEach(() => machine.stop());

describe("an entry cannot be made another", () => {
  // The class is not exported, so a built entry is the way to its constructor: reflection is fine in a test.
  const load = async () => () => "passed" as const;
  const built = entry.run(load);

  test("an entry is frozen", () => {
    expect(() => Object.assign(built, { escapes: Exit.hook })).toThrow(TypeError);
  });

  test("the makers are frozen: none can be swapped", () => {
    expect(() => Object.assign(entry, { run: entry.hook })).toThrow(TypeError);
  });

  test("the class is frozen: its makers cannot be swapped", () => {
    expect(Object.isFrozen(built.constructor)).toBe(true);
    expect(() => Object.assign(built.constructor, { making: {} })).toThrow(TypeError);
  });
});

describe("how an error that escapes a command ends", () => {
  // main ends an escaped error with the escapes of the entry that ran: the hook speaks its protocol, the guard its own.
  test.each([
    ["hook", Exit.hook],
    ["__guard", Exit.guard],
    ["run", Exit.run],
    ["status", Exit.run],
    ["help", Exit.run],
  ])("%s ends as the %s", (name, converter) => {
    expect(COMMANDS[name]?.escapes).toBe(converter);
  });

  test("a guard that has no channel to speak on ends as noGuard, not as the crash of a command", async () => {
    const guard = machine.menisk("__guard", "1", "--", "true");
    expect((await machine.result(guard)).code).toBe(Exit.guard.crashed.status);
  });
});

/** The commands a person may ask about: not the guard, and not the ways to ask for the whole help. */
const DOCUMENTED = Object.keys(COMMANDS).filter(
  (name) => !["__guard", "help", "--help", "-h"].includes(name),
);

describe("the help of a command", () => {
  test("every command a person types has an entry in the help, and every entry a command", () => {
    const entries = HELP_GROUPS.flatMap((group) => group.entries.map(({ name }) => name));
    expect(entries.sort()).toEqual([...DOCUMENTED].sort());
  });

  test.each(DOCUMENTED)("%s --help and -h say it, end with 0 and run nothing", async (name) => {
    mkdirSync(join(machine.home, ".claude"));
    for (const asked of ["--help", "-h"]) {
      const answered = await machine.result(machine.start([MAIN, name, asked]));
      expect([answered.code, answered.errors]).toEqual([0, ""]);
      expect(answered.output).toStartWith(`menisk ${name}: `);
    }
    expect(readdirSync(join(machine.home, ".claude"))).toEqual([]);
    expect(existsSync(join(machine.home, ".menisk", "queue.db"))).toBe(false);
  });

  test("a --help after -- is a word of the command to run", async () => {
    // A shell gives its words back the same on every system; GNU echo answers `--help` itself.
    const back = ["sh", "-c", 'printf "%s\\n" "$1"', "x", "--help"];
    const ran = await machine.result(machine.start([MAIN, "run", "--", ...back]));
    expect([ran.code, ran.output]).toEqual([0, "--help\n"]);
  });

  test.each(["psql -h localhost -c x", "pnpm test --help"])(
    "`menisk run %s`, its -- forgotten, is refused and prints no help",
    async (line) => {
      const answered = await machine.result(machine.start([MAIN, "run", ...line.split(" ")]));
      expect([answered.code, answered.output]).toEqual([2, ""]);
    },
  );

  test.each([
    { name: "status", words: ["--lvie"] },
    { name: "update", words: ["now"] },
    { name: "run", words: [] },
  ])("a wrong command line of $name is told where its help is", async ({ name, words }) => {
    const answered = await machine.result(machine.start([MAIN, name, ...words]));
    expect(answered.code).toBe(2);
    expect(answered.errors).toContain(`(see menisk ${name} --help)\n`);
  });
});

describe("which commands make the queue", () => {
  test("every command is one that makes it or one that never does, and a new one must say which", () => {
    const readers = new Set(Object.values(READERS).map(({ args: [command] }) => command));
    expect([...readers, ...WRITERS].sort()).toEqual(Object.keys(COMMANDS).sort());
  });

  for (const [name, way] of Object.entries(READERS)) {
    test.skipIf(way.person === true && !HAS_TERMINAL_TOOL)(
      `${name} on a machine with no queue makes none, the update check being on`,
      async () => {
        expect((await machine.result(ask(machine, way, checkOn))).code).toBe(0);
        expect(existsSync(join(machine.home, ".menisk", "queue.db"))).toBe(false);
      },
    );
  }
});
