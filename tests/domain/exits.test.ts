import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { EXIT_CODES, GUARD_EXIT_CODES, HOOK_EXIT_CODES } from "../../src/domain/exit-codes.ts";
import { Exit, PassedThrough } from "../../src/domain/exits.ts";

// One list of names per table, checked against the table's keys, so a name added to a table fails here until it is
// listed and converted.
const RUN_NAMES = [
  "passed",
  "catchAll",
  "forThePerson",
  "tooLong",
  "notExecutable",
  "notFound",
  "runaway",
  "stopped",
] as const;
const GUARD_NAMES = [
  "notAsked",
  "noGuard",
  "otherProtocol",
  "catchAll",
  "notExecutable",
  "notFound",
  "wrapperGone",
] as const;
const HOOK_NAMES = ["nothingToSay", "answered", "nonBlockingError"] as const;

describe("the converter of a table gives the number of each of its names", () => {
  test("the lists name every key of their table", () => {
    expect(Object.keys(EXIT_CODES).sort()).toEqual([...RUN_NAMES].sort());
    expect(Object.keys(GUARD_EXIT_CODES).sort()).toEqual([...GUARD_NAMES].sort());
    expect(Object.keys(HOOK_EXIT_CODES).sort()).toEqual([...HOOK_NAMES].sort());
  });
  test.each(RUN_NAMES)("run %s", (name) => {
    expect(Exit.run.exit(name).status).toBe(EXIT_CODES[name]);
  });
  test.each(GUARD_NAMES)("guard %s", (name) => {
    expect(Exit.guard.exit(name).status).toBe(GUARD_EXIT_CODES[name]);
  });
  test.each(HOOK_NAMES)("hook %s", (name) => {
    expect(Exit.hook.exit(name).status).toBe(HOOK_EXIT_CODES[name]);
  });
});

test("an error that escapes a command ends in the numbers of its own protocol", () => {
  expect([Exit.run.crashed.status, Exit.run.told.status]).toEqual([1, 2]);
  expect([Exit.hook.crashed.status, Exit.hook.told.status]).toEqual([1, 1]);
  expect([Exit.guard.crashed.status, Exit.guard.told.status]).toEqual([2, 2]);
});

describe("the status of a program that ran passes through", () => {
  test("as it said it", () => {
    expect(Exit.run.exit(PassedThrough.exited(3)).status).toBe(3);
    expect(Exit.hook.exit(PassedThrough.exited(7)).status).toBe(7);
    expect(Exit.guard.exit(PassedThrough.exited(0)).status).toBe(0);
  });
  test("a signal ends as a shell tells it", () => {
    expect(PassedThrough.signalled("SIGKILL").status).toBe(137);
    expect(PassedThrough.signalled("SIGHUP").status).toBe(129);
  });
  // `toEqual` of a class with a private field is blind to it, so the status is a public field: the tests that hold a
  // status are only as good as this.
  test("two statuses differ for the equality of the tests, alone and nested", () => {
    expect(PassedThrough.exited(3)).not.toEqual(PassedThrough.exited(5));
    expect(PassedThrough.exited(3)).not.toStrictEqual(PassedThrough.exited(5));
    expect({ end: "exited", status: PassedThrough.exited(3) }).not.toEqual({
      end: "exited",
      status: PassedThrough.exited(0),
    });
    expect(PassedThrough.exited(3)).toEqual(PassedThrough.exited(3));
  });
});

describe("what was made cannot be made another", () => {
  test("an Exit, a converter and a status are frozen", () => {
    expect(() => Object.assign(Exit.run.told, { status: 0 })).toThrow(TypeError);
    expect(Exit.run.told.status).toBe(2);
    expect(() => Object.assign(Exit.run, { exit: () => Exit.run.told })).toThrow(TypeError);
    expect(() => Object.assign(PassedThrough.exited(3), { status: 0 })).toThrow(TypeError);
  });
  test("the classes are frozen: their converters and factories cannot be swapped", () => {
    expect(() => Object.assign(Exit, { run: Exit.hook })).toThrow(TypeError);
    expect(() => Object.assign(PassedThrough, { exited: PassedThrough.signalled })).toThrow(
      TypeError,
    );
    expect(Exit.run).not.toBe(Exit.hook);
  });
  test("the tables are frozen", () => {
    expect(() => Object.assign(EXIT_CODES, { passed: 9 })).toThrow(TypeError);
    expect(() => Object.assign(GUARD_EXIT_CODES, { notAsked: 9 })).toThrow(TypeError);
    expect(() => Object.assign(HOOK_EXIT_CODES, { answered: 9 })).toThrow(TypeError);
  });
});

describe("the converter fails closed", () => {
  /** What main does with an error that escapes its command: it ends as the `crashed` of that command's protocol. */
  const endedAs = (end: () => Exit) => {
    try {
      return end();
    } catch {
      return Exit.run.crashed;
    }
  };
  test("on a status that is not an integer", () => {
    expect(() => Exit.run.exit(PassedThrough.exited(1.5))).toThrow("not an exit status");
    expect(endedAs(() => Exit.run.exit(PassedThrough.exited(1.5))).status).toBe(1);
  });
  test("on a value that only looks like an ending: an `any` holds no status", () => {
    expect(() => Exit.run.exit(Object.create(null))).toThrow("not an exit status");
    expect(endedAs(() => Exit.run.exit(Object.create(null))).status).toBe(1);
  });
});

test("a second copy of the module, a split chunk, has its own converters with the same numbers", async () => {
  const url = `${join(import.meta.dir, "..", "..", "src", "domain", "exits.ts")}?second-copy`;
  const copy: typeof import("../../src/domain/exits.ts") = await import(url);
  expect(copy.Exit).not.toBe(Exit);
  // Told by its type, not by its class: a status of the other copy is read right.
  expect(copy.Exit.run.exit(PassedThrough.exited(4)).status).toBe(4);
  expect(Exit.run.exit(copy.PassedThrough.exited(4)).status).toBe(4);
  expect(copy.Exit.run.exit("tooLong").status).toBe(124);
});
