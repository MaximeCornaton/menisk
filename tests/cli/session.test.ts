import { expect, test } from "bun:test";
import { session } from "../../src/cli/run.ts";

const under = (program: string) => [
  { pid: 5, parent: 1, path: program },
  { pid: 6, parent: 5, path: "/usr/bin/sh" },
];

// The list `menisk run` uses: every agent is a session, on every system, whether it gets the hook there or not.
test.each([
  ["Claude Code", "/home/a/.local/bin/claude"],
  ["Codex", "/usr/local/bin/codex"],
  ["Gemini CLI", "/usr/local/bin/gemini"],
  ["Copilot CLI", "/usr/local/bin/copilot"],
])("a command below %s belongs to the session of that agent", (_, program) => {
  expect(session({}, () => under(program), 6)).toBe(5);
});

test("a command below nothing known is its own session: its parent", () => {
  expect(session({}, () => under("/usr/bin/zsh"), 6)).toBe(6);
});

test("the pid an agent gives to its commands is kept, and the processes are not even listed", () => {
  const listed = () => {
    throw new Error("listed");
  };
  expect(session({ CLAUDE_PID: "321" }, listed, 6)).toBe(321);
});
