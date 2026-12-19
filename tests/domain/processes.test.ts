import { describe, expect, test } from "bun:test";
import { AGENTS } from "../../src/adapters/agents/index.ts";
import { descendantsOf, Seen } from "../../src/domain/processes.ts";
import { sessionOf } from "../../src/domain/session.ts";

const isAgent = (path: string) => AGENTS.some((agent) => agent.processes.test(path));

const TREE = [
  { pid: 1, parent: 0 },
  { pid: 10, parent: 1 },
  { pid: 11, parent: 10 },
  { pid: 12, parent: 11 },
  { pid: 13, parent: 10 },
  { pid: 20, parent: 1 },
];

describe("descendantsOf", () => {
  test("every level below, a parent before its children, never itself", () => {
    expect(descendantsOf(TREE, 10).map((one) => one.pid)).toEqual([11, 12, 13]);
  });

  test("nothing below a process that is gone", () => {
    expect(descendantsOf(TREE, 99)).toEqual([]);
  });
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

describe("Seen", () => {
  const starts = new Map([
    [1, "a"],
    [2, "b"],
  ]);
  const startOf = (pid: number) => starts.get(pid);

  test("keeps what it saw when it is no longer found", () => {
    const seen = new Seen();
    expect(seen.look([1, 2], startOf)).toEqual([1, 2]);
    expect(seen.look([], startOf)).toEqual([1, 2]);
  });

  test("drops a process that ended, or whose pid another process has now", () => {
    const seen = new Seen();
    seen.look([1, 2], startOf);
    starts.set(1, "other");
    starts.delete(2);
    expect(seen.look([], startOf)).toEqual([]);
  });

  test("never remembers a process whose start cannot be read", () => {
    const seen = new Seen();
    expect(seen.look([9], startOf)).toEqual([]);
  });
});
