import { describe, expect, test } from "bun:test";
import { AGENTS } from "../../src/adapters/agents/index.ts";
import { heldBy, mayBeChildOf, Roster } from "../../src/domain/processes.ts";
import { sessionOf } from "../../src/domain/session.ts";

const isAgent = (path: string) => AGENTS.some((agent) => agent.processes.test(path));

describe("sessionOf", () => {
  const under = (path: string) => [
    { pid: 1, parent: 0, path: "/sbin/launchd" },
    { pid: 5, parent: 1, path },
    { pid: 6, parent: 5, path: "/bin/zsh" },
    { pid: 7, parent: 6, path: "/x/claude/bash" },
  ];

  test.each([
    "/usr/local/bin/claude",
    "/opt/homebrew/bin/codex",
    "/x/native-binary/claude",
    "/x/share/claude/versions/2.1.290",
  ])("the Claude Code process above: %s", (path) => {
    expect(sessionOf(under(path), 7, isAgent)).toBe(5);
  });

  test("the parent when no Claude Code is above", () => {
    expect(sessionOf(under("/bin/zsh"), 7, isAgent)).toBe(7);
  });

  test("the parent when it is already gone", () => {
    expect(sessionOf(under("/bin/claude"), 99, isAgent)).toBe(99);
  });
});

describe("the process of each agent, by the name of its program (from the documentation or the binary name: none was run)", () => {
  const under = (path: string) => [
    { pid: 1, parent: 0, path: "/sbin/launchd" },
    { pid: 5, parent: 1, path },
    { pid: 7, parent: 5, path: "/bin/zsh" },
  ];

  test.each([
    ["Claude Code", "/usr/local/bin/claude"],
    ["Codex", "/opt/homebrew/bin/codex"],
    ["Gemini CLI", "/usr/local/bin/gemini"],
    ["GitHub Copilot CLI", "/usr/local/bin/copilot"],
  ])("%s: %s", (name, path) => {
    expect(AGENTS.filter((agent) => agent.processes.test(path)).map((agent) => agent.name)).toEqual(
      [name],
    );
    expect(sessionOf(under(path), 7, isAgent)).toBe(5);
  });

  test("a program that only starts or ends with the name is not an agent", () => {
    for (const path of [
      "/usr/bin/copilot-language-server",
      "/x/gemini-helper",
      "/usr/bin/notcopilot",
      "/x/mygemini",
      "/bin/zsh",
    ]) {
      expect(sessionOf(under(path), 7, isAgent)).toBe(7);
    }
  });
});

describe("heldBy", () => {
  const STARTS: ReadonlyMap<number, string> = new Map([
    [10, "b:100"],
    [11, "b:110"],
    [12, "b:120"],
    [13, "b:90"],
  ]);
  const startOf = (pid: number) => STARTS.get(pid);
  /** The starts of the table, but for those of `unreadable`. */
  const without =
    (...unreadable: number[]) =>
    (pid: number) =>
      unreadable.includes(pid) ? undefined : startOf(pid);
  const tree = [
    { pid: 11, parent: 10 },
    { pid: 12, parent: 11 },
    { pid: 13, parent: 11 },
    { pid: 20, parent: 1 },
  ];

  test("the roots and every level below, never a process that left or an older one", () => {
    expect(heldBy(tree, [10], startOf).sort()).toEqual([10, 11, 12]);
  });

  test("the roots come first, and each process after its parent", () => {
    const chain = [
      { pid: 11, parent: 10 },
      { pid: 12, parent: 11 },
    ];
    expect(heldBy(chain, [10], startOf)).toEqual([10, 11, 12]);
  });

  test("a daemon whose parent ended is not held, however it started", () => {
    expect(heldBy(tree, [10], startOf)).not.toContain(20);
  });

  test("a root is held when it is not listed", () => {
    expect(heldBy([], [10], startOf)).toEqual([10]);
  });

  test("no root, nothing held", () => {
    expect(heldBy(tree, [], startOf)).toEqual([]);
  });

  test("a child whose start cannot be read is held", () => {
    expect(heldBy(tree, [10], without(12)).sort()).toEqual([10, 11, 12]);
  });

  test("a child that is older than a parent whose start cannot be read is held", () => {
    expect(heldBy(tree, [10], without(11)).sort()).toEqual([10, 11, 12, 13]);
  });

  test("the start of a parent is read once, whatever its number of children", () => {
    const reads: number[] = [];
    heldBy(tree, [10], (pid) => {
      reads.push(pid);
      return startOf(pid);
    });
    // Process 11 has two children: its start is read once for them, and once as the child of 10.
    expect(reads.filter((pid) => pid === 11)).toHaveLength(2);
  });
});

describe("Roster", () => {
  const fresh = () =>
    new Map([
      [1, "a"],
      [2, "b"],
    ]);

  test("keeps what an earlier look found, while it is the process seen", () => {
    const starts = fresh();
    const roster = new Roster();
    const startOf = (pid: number) => starts.get(pid);
    expect(roster.look([1, 2], startOf)).toEqual([
      { pid: 1, born: "a" },
      { pid: 2, born: "b" },
    ]);
    expect(roster.look([], startOf)).toEqual([
      { pid: 1, born: "a" },
      { pid: 2, born: "b" },
    ]);
  });

  test("gives each the start of this look, and a remembered one the start it was remembered with", () => {
    const starts = fresh();
    const roster = new Roster();
    const startOf = (pid: number) => starts.get(pid);
    roster.look([1, 2], startOf);
    expect(roster.look([2], startOf)).toEqual([
      { pid: 2, born: "b" },
      { pid: 1, born: "a" },
    ]);
  });

  test("drops one that ended, or whose pid another process has now", () => {
    const starts = fresh();
    const roster = new Roster();
    const startOf = (pid: number) => starts.get(pid);
    roster.look([1, 2], startOf);
    starts.set(1, "other");
    starts.delete(2);
    expect(roster.look([], startOf)).toEqual([]);
  });

  test("holds what is found whatever its start says, and never remembers it", () => {
    const starts = fresh();
    const roster = new Roster();
    const startOf = (pid: number) => starts.get(pid);
    expect(roster.look([9], startOf)).toEqual([{ pid: 9, born: undefined }]);
    expect(roster.look([], startOf)).toEqual([]);
  });
});

describe("mayBeChildOf", () => {
  // A FILETIME is above 2^53: a Number gives the same value to two starts that are a tick apart.
  const TICK = 133_500_000_000_000_001n;
  const BEFORE = (TICK - 1n).toString();
  const AFTER = TICK.toString();

  test("a parent that started before the child, or in the same tick, may be its parent", () => {
    expect(mayBeChildOf(AFTER, BEFORE)).toBe(true);
    expect(mayBeChildOf(AFTER, AFTER)).toBe(true);
  });

  test("a parent that started after the child is a pid given again, even by one tick", () => {
    expect(mayBeChildOf(BEFORE, AFTER)).toBe(false);
  });

  test("the digits after the last colon are the start, as Linux writes them behind its boot", () => {
    expect(mayBeChildOf("boot-a:200", "boot-a:100")).toBe(true);
    expect(mayBeChildOf("boot-a:100", "boot-a:200")).toBe(false);
  });

  test("two starts that cannot both be read cannot say it: the process is held", () => {
    expect(mayBeChildOf(undefined, AFTER)).toBe(true);
    expect(mayBeChildOf(BEFORE, undefined)).toBe(true);
    expect(mayBeChildOf("not digits", AFTER)).toBe(true);
  });

  test("heldBy tells two starts a tick apart", () => {
    const starts = new Map([
      [1, BEFORE],
      [2, AFTER],
      [3, BEFORE],
    ]);
    const processes = [
      { pid: 2, parent: 1 },
      { pid: 3, parent: 2 },
    ];
    expect(heldBy(processes, [1], (pid) => starts.get(pid))).toEqual([1, 2]);
  });
});
