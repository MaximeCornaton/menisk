import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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

const process = (pid: number, group: number, session: number, start = 100, state = "S") => {
  mkdirSync(join(root, "proc", String(pid)), { recursive: true });
  const zeros = Array(15).fill(0).join(" ");
  writeFileSync(
    join(root, "proc", String(pid), "stat"),
    `${pid} (a b) ${state} 1 ${group} ${session} ${zeros} ${start} 0\n`,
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
});
