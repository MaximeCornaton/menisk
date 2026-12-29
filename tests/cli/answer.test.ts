import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { EXIT_CODES } from "../../src/domain/exit-codes.ts";
import { isList, parseJson } from "../../src/domain/json.ts";
import { jsonAt } from "../support.ts";
import { MAIN, PIPE_HOLDS, TestMachine } from "./machine.ts";

/** Sessions enough for their list to be several times that. Each is written to the disk alone: few, with a long name. */
const SESSIONS = 250;
const nameOf = (at: number) => `s${at}`.padEnd(200, "-");

/** Reads one byte, so that the answer has begun, and leaves the pipe full for a while before it reads the rest. */
const SLOW = "{ dd bs=1 count=1 2>/dev/null; sleep 0.5; cat; }";
/** Closes, as `head -1` does, while the answer waits for room. */
const CLOSES_EARLY = "{ dd bs=1 count=1 >/dev/null 2>&1; sleep 0.2; }";
/** Has closed, or is about to, when the answer begins. */
const READS_NOTHING = "true";

let machine: TestMachine;
beforeEach(() => {
  machine = new TestMachine();
  const project = join(machine.home, ".claude", "projects", "p");
  mkdirSync(project, { recursive: true });
  for (let at = 0; at < SESSIONS; at++) {
    const call = {
      type: "assistant",
      timestamp: new Date().toISOString(),
      message: {
        id: `m${at}`,
        model: "claude-opus-5-5",
        usage: { input_tokens: 1, output_tokens: 10, speed: "standard" },
      },
    };
    writeFileSync(join(project, `${nameOf(at)}.jsonl`), `${JSON.stringify(call)}\n`);
  }
});
afterEach(() => machine.stop());

/** `menisk tokens` on those sessions, in a line of the shell where it is `"$@"`. */
const longAnswer = (line: string) =>
  machine.result(
    machine.start(["/bin/sh", "-c", line, "sh", MAIN, "tokens", "--json", "--by", "session"], {
      env: { CLAUDE_CONFIG_DIR: undefined },
    }),
  );
/** The same, read through a pipe by `reader`: how the program ended is said on stderr, after what it said there. */
const readBy = (reader: string) => longAnswer(`{ "$@"; echo "ended $?" >&2; } | ${reader}`);
const ENDED_WELL = `ended ${EXIT_CODES.passed}\n`;

test("an answer longer than a pipe holds is whole for a reader that is slow", async () => {
  const { output, errors } = await readBy(SLOW);
  expect(errors).toBe(ENDED_WELL);
  expect(output.length).toBeGreaterThan(PIPE_HOLDS);
  const groups = jsonAt(parseJson(output), "groups");
  expect(isList(groups) && groups.length).toBe(SESSIONS);
});

test.each([CLOSES_EARLY, READS_NOTHING])(
  "a reader that closes early is no failure, and nothing is said of it: %s",
  async (reader) => {
    expect((await readBy(reader)).errors).toBe(ENDED_WELL);
  },
);

/** What is said of an answer that an output open for reading only refuses, as a full disk would. */
const LOST = /^menisk: the answer could not be written: EBADF.*\n$/;

test("a refusal of the hook that cannot be written is said, and is no answer", async () => {
  const asked = { tool_name: "Bash", tool_input: { command: "npx tsc" }, cwd: machine.home };
  const { errors, code } = await machine.result(
    machine.start(["/bin/sh", "-c", 'printf %s "$ASKED" | "$@" 1</dev/null', "sh", MAIN, "hook"], {
      env: { ASKED: JSON.stringify(asked) },
    }),
  );
  expect(errors).toMatch(LOST);
  expect(code).toBe(EXIT_CODES.catchAll);
});

test("an answer that cannot be written is said, in one line, and is not a success", async () => {
  const { errors, code } = await longAnswer('"$@" 1</dev/null');
  expect(code).toBe(EXIT_CODES.forThePerson);
  expect(errors).toMatch(LOST);
});
