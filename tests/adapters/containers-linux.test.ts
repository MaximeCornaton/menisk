import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { linuxAt } from "../../src/adapters/linux/system.ts";
import { NoAnswer } from "../../src/adapters/no-answer.ts";
import type { Container } from "../../src/domain/container.ts";

// A Linux that is a folder: which processes are in a session, from what /proc/<pid>/stat says.
let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "menisk-session-"));
  mkdirSync(join(root, "proc/sys/kernel/random"), { recursive: true });
  writeFileSync(join(root, "proc/sys/kernel/random/boot_id"), "boot\n");
});
afterEach(() => rmSync(root, { recursive: true }));

const process = (
  pid: number,
  group: number,
  session: number,
  start = 100,
  state = "S",
  parent = 1,
) => {
  mkdirSync(join(root, "proc", String(pid)), { recursive: true });
  const zeros = Array(15).fill(0).join(" ");
  writeFileSync(
    join(root, "proc", String(pid), "stat"),
    `${pid} (a b) ${state} ${parent} ${group} ${session} ${zeros} ${start} 0\n`,
  );
};
const LEADER: Container = { kind: "session", id: 50, born: "boot:100" };
const members = (container = LEADER) =>
  linuxAt(root).containers.members(container, { pid: 1, born: "x" });

describe("the members of a session", () => {
  test("are the processes whose session is its leader, in any group, the leader apart", () => {
    process(50, 50, 50);
    process(51, 50, 50);
    process(52, 52, 50);
    process(53, 53, 53);
    process(54, 54, 1);
    expect(members().sort()).toEqual([51, 52]);
  });

  test("do not include a process that ended but was not collected", () => {
    process(50, 50, 50);
    process(51, 50, 50, 100, "Z");
    expect(members()).toEqual([]);
  });

  test("are not told when one process cannot be read: that is not none", () => {
    process(50, 50, 50);
    process(51, 50, 50);
    rmSync(join(root, "proc/51/stat"));
    mkdirSync(join(root, "proc/51/stat"));
    expect(() => members()).toThrow(NoAnswer);
  });

  test("are not told when a stat says nothing that can be read", () => {
    process(50, 50, 50);
    mkdirSync(join(root, "proc/51"), { recursive: true });
    writeFileSync(join(root, "proc/51/stat"), "garbage");
    expect(() => members()).toThrow(NoAnswer);
  });

  test("are none when the number of the session was given again to another process", () => {
    process(50, 50, 50, 999);
    process(51, 50, 50);
    expect(members()).toEqual([]);
  });

  test("are still told when the leader has ended and its children live on", () => {
    process(51, 50, 50);
    expect(members()).toEqual([51]);
  });

  test("are none when the leader started before the machine did: that session is gone", () => {
    process(51, 50, 50);
    expect(members({ ...LEADER, born: "earlier:100" })).toEqual([]);
  });

  // A container that restarts keeps the boot id of its host, and its pids start again.
  test("are none when the leader started before the first process: the container restarted", () => {
    process(1, 1, 1, 900_000);
    process(51, 50, 50, 900_100);
    expect(members()).toEqual([]);
    expect(members({ ...LEADER, born: "boot:900000" })).toEqual([51]);
  });
});

describe("the members that left their session", () => {
  test("are those whose parent is a member and that started after it, whatever they call", () => {
    process(50, 50, 50);
    process(51, 50, 50, 110);
    process(52, 52, 52, 120, "S", 51);
    process(53, 53, 53, 130, "S", 52);
    expect(members().sort()).toEqual([51, 52, 53]);
  });

  test("are a child that started in the same tick as its parent", () => {
    process(50, 50, 50);
    process(51, 50, 50, 110);
    process(52, 52, 52, 110, "S", 51);
    expect(members().sort()).toEqual([51, 52]);
  });

  test("are not a process that started before the parent it names: that number is a stranger's", () => {
    process(50, 50, 50);
    process(51, 50, 50, 200);
    process(52, 52, 52, 120, "S", 51);
    expect(members()).toEqual([51]);
  });

  test("are not a daemon whose parent has ended and was given to init", () => {
    process(50, 50, 50);
    process(52, 52, 52, 120, "S", 1);
    expect(members()).toEqual([]);
  });

  test("are not told by a fallback when the processes cannot be listed", () => {
    rmSync(join(root, "proc"), { recursive: true });
    expect(() => linuxAt(root).containers.members(LEADER, { pid: 1, born: "x" })).toThrow(NoAnswer);
  });
});

describe("a /proc that hides the processes of others (hidepid)", () => {
  const unreadable = (pid: number) => {
    // A stat that cannot be opened, as the kernel does for another user's process.
    chmodSync(join(root, "proc", String(pid), "stat"), 0);
  };
  // Root reads everything: the refusal cannot be made.
  const asRoot = globalThis.process.getuid?.() === 0;

  test.skipIf(asRoot)("lets a process of another user be: it is not a member", () => {
    process(50, 50, 50);
    process(51, 50, 50);
    process(60, 60, 60);
    unreadable(60);
    const here = statSync(join(root, "proc/60")).uid;
    const reads = linuxAt(root, here + 1);
    expect(reads.containers.members(LEADER, { pid: 1, born: "x" })).toEqual([51]);
  });

  test.skipIf(asRoot)("does not let one of its own that cannot be read pass as none", () => {
    process(50, 50, 50);
    process(60, 60, 60);
    unreadable(60);
    const here = statSync(join(root, "proc/60")).uid;
    expect(() => linuxAt(root, here).containers.members(LEADER, { pid: 1, born: "x" })).toThrow(
      NoAnswer,
    );
  });
});
