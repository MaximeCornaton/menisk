import { describe, expect, test } from "bun:test";
import { AGENTS } from "../../src/adapters/agents/index.ts";
import {
  heldBy,
  identityIn,
  judges,
  ofTwoBoots,
  type Process,
  Roster,
  textOf,
} from "../../src/domain/processes.ts";
import { sessionOf } from "../../src/domain/session.ts";

const isAgent = (path: string) => AGENTS.some((agent) => agent.processes.test(path));

test.each([
  ["its own view", "pid:[1]", "pid:[1]", true],
  ["another view", "pid:[1]", "pid:[2]", false],
  ["a row with none", "pid:[1]", null, true],
  ["a program with none", undefined, "pid:[2]", true],
])("who judges a row: %s", (_, mine, theirs, judged) => {
  expect(judges(mine, theirs)).toBe(judged);
});

test.each([
  ["a:1", "b:1", true],
  ["a:1", "a:2", false],
  // macOS names no boot in a start.
  ["100", "b:1", false],
  ["a:1", "200", false],
])("two boots, by the starts %s and %s: %p", (one, other, two) => {
  expect(ofTwoBoots(one, other)).toBe(two);
});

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
  /** A table of processes that a test changes between two looks: the parent and the start of each. */
  function machine(first: readonly (readonly [pid: number, parent: number, start: string])[]) {
    const table = new Map<number, { parent: number; start: string }>();
    const put = (pid: number, parent: number, start: string) => table.set(pid, { parent, start });
    for (const one of first) put(...one);
    const listed = (): Process[] => [...table].map(([pid, { parent }]) => ({ pid, parent }));
    const startOf = (pid: number) => table.get(pid)?.start;
    return {
      put,
      end: (pid: number) => table.delete(pid),
      look: (roster: Roster, roots: readonly number[]) => roster.look(listed, roots, startOf),
    };
  }

  test("keeps what an earlier look found, while it is the process seen", () => {
    const { put, end, look } = machine([
      [1, 0, "b:1"],
      [2, 1, "b:2"],
    ]);
    const roster = new Roster();
    expect(look(roster, [1])).toEqual([1, 2]);
    end(1);
    put(2, 0, "b:2");
    expect(look(roster, [])).toEqual([2]);
  });

  test("holds what a remembered process starts after its own parent ended, and what that starts", () => {
    const { put, end, look } = machine([
      [1, 0, "b:1"],
      [2, 1, "b:2"],
    ]);
    const roster = new Roster();
    look(roster, [1]);
    end(1);
    put(2, 0, "b:2");
    put(3, 2, "b:3");
    put(4, 3, "b:4");
    expect(look(roster, [])).toEqual([2, 3, 4]);
    // Found once, held to its end, whatever ends above it.
    end(2);
    end(3);
    put(4, 0, "b:4");
    expect(look(roster, [])).toEqual([4]);
  });

  test("never holds what left before the first look", () => {
    const { look } = machine([
      [1, 0, "b:1"],
      [2, 0, "b:2"],
    ]);
    expect(look(new Roster(), [1])).toEqual([1]);
  });

  test("drops one that ended, or whose pid another process has now", () => {
    const { put, end, look } = machine([
      [1, 0, "b:1"],
      [2, 1, "b:2"],
    ]);
    const roster = new Roster();
    look(roster, [1]);
    put(1, 0, "b:9");
    end(2);
    expect(look(roster, [])).toEqual([]);
    expect(roster.found()).toEqual([]);
  });

  test("holds what is found whatever its start says, and never remembers it", () => {
    const roster = new Roster();
    const listed = () => [{ pid: 9, parent: 1 }];
    expect(roster.look(listed, [9], () => undefined)).toEqual([9]);
    expect(roster.found()).toEqual([]);
    expect(roster.look(listed, [], () => undefined)).toEqual([]);
  });

  test("goes on from what the looks of another process found", () => {
    const { put, look } = machine([
      [2, 0, "b:2"],
      [3, 2, "b:3"],
    ]);
    const roster = new Roster([
      { pid: 2, born: "b:2" },
      { pid: 5, born: "b:5" },
    ]);
    put(5, 0, "b:9");
    expect(look(roster, [])).toEqual([2, 3]);
    expect(roster.found()).toEqual([
      { pid: 2, born: "b:2" },
      { pid: 3, born: "b:3" },
    ]);
  });
});

test("a process written down as one text is read back the same, its start with colons included", () => {
  const one = { pid: 12, born: "7f3a-boot:345" };
  expect(identityIn(textOf(one))).toEqual(one);
  expect(["", "12", ":345"].map(identityIn)).toEqual([undefined, undefined, undefined]);
});
