import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readLimits } from "../../src/adapters/machine.ts";
import { thisProcess } from "../../src/adapters/processes.ts";
import { JOB_VARIABLE } from "../../src/domain/queue.ts";
import type { Environment } from "../../src/domain/workers.ts";
import { GONE_RUN } from "../support.ts";
import { deny, INSIDE_A_JOB, markedBy, told } from "./hook-door.ts";
import { fromSources, TestMachine } from "./machine.ts";

/*
 * Every kind of advice, through both doors: what the hook tells an agent of a command, and what `explain` says it tells.
 */

const CALLER = "/tools/heavy.sh";
const rule = (match: string, more: object = {}) => ({
  class: "c",
  why: "never here",
  match,
  cost: 4,
  timeout: 5,
  cached: false,
  ...more,
});
/** GB of the heaviest job of this machine that is not worth queuing, and one just above it. */
const LARGEST_UNQUEUED = readLimits().queueFrom;
const JUST_ABOVE = LARGEST_UNQUEUED + 0.1;
const RULES = [
  rule("^npm publish", { refused: "unless-allowed" }),
  rule("^npm run edge", { cost: LARGEST_UNQUEUED }),
  rule("^npm run past", { cost: JUST_ABOVE }),
  rule("^npm ls", { cost: 0.2 }),
  rule("^npm "),
  rule("^make site", { folder: "^web/$" }),
  rule("^/tools/heavy\\.sh "),
];

let machine: TestMachine;
beforeAll(() => {
  machine = new TestMachine(RULES);
  writeFileSync(
    join(machine.home, ".menisk", "rules.json"),
    JSON.stringify({ caller: CALLER, rules: RULES }),
  );
  deny(machine.home, "git push *", "npm publish", "npm root", "npm ls --all");
});
afterAll(() => machine.stop());

const OUTSIDE: Environment = {};
/** A run that has no row, as one beside the queue. */
const BESIDE = markedBy(thisProcess(), undefined);
/** A program that outlived its job, as a terminal server a job started. */
const OUTLIVED = markedBy(GONE_RUN, 1);
const NO_RUN: Environment = { [JOB_VARIABLE]: "1" };

const left = (command: string) => `Your agent is not told to queue ${command}: your rule `;
const silent = (command: string, why: string) =>
  `Your agent is not told to queue ${command}: ${why}`;
const refused = (command: string) => `Your agent is told that ${command} is refused.`;
const plain = (command: string) => `Your agent is told that ${command} may go around your rule `;

/** The kind, the command, where it is asked from, what the hook says in part (nothing for silence), and `explain`. */
type Row = [string, string, Environment, string | undefined, string];

test.each<Row>([
  ["queue", "npm test", OUTSIDE, "needs 4.0GB: put", "Your agent is told to queue npm test:"],
  // The two sides of the size the hook leaves alone: a command of the program that judged a size itself would move this edge.
  ["just large", "npm run past", OUTSIDE, ": put", "Your agent is told to queue npm run past:"],
  [
    "the largest small",
    "npm run edge",
    OUTSIDE,
    undefined,
    silent("npm run edge", "it needs little"),
  ],
  ["refused", "npm publish", OUTSIDE, "is refused: never here", refused("npm publish")],
  [
    "refused, queued around a rule",
    "menisk run -- npm publish",
    OUTSIDE,
    "is refused: never here",
    refused("menisk run -- npm publish"),
  ],
  [
    "written plain",
    "menisk run -- git push origin",
    OUTSIDE,
    "write it without menisk run",
    plain("menisk run -- git push origin"),
  ],
  ["left to a rule", "npm root", OUTSIDE, undefined, left("npm root")],
  ["left to a rule, small too", "npm ls --all", OUTSIDE, undefined, left("npm ls --all")],
  ["small", "npm ls", OUTSIDE, undefined, silent("npm ls", "it needs little enough")],
  ["unread", "docker build .", OUTSIDE, undefined, silent("docker build .", "its hook does not")],
  [
    "unmeasured",
    "bunx cowsay a.txt",
    OUTSIDE,
    undefined,
    silent("bunx cowsay a.txt", "no rule describes it"),
  ],
  [
    "behind the caller",
    `${CALLER} npm test`,
    OUTSIDE,
    undefined,
    silent(`${CALLER} npm test`, `it is already written behind ${CALLER}.`),
  ],
  ["inside a job", "npm test", INSIDE_A_JOB, undefined, silent("npm test", "it runs inside a job")],
  ["inside a job with no row", "npm test", BESIDE, undefined, silent("npm test", "it runs inside")],
  [
    "a mark whose run is dead",
    "npm test",
    OUTLIVED,
    "needs 4.0GB: put",
    "Your agent is told to queue",
  ],
  [
    "a mark that names no run",
    "npm test",
    NO_RUN,
    "needs 4.0GB: put",
    "Your agent is told to queue",
  ],
  [
    "inside a job, refused",
    "npm publish --tag x",
    INSIDE_A_JOB,
    undefined,
    silent("npm publish --tag x", "it runs inside a job"),
  ],
  [
    "small, inside a job",
    "npm ls",
    INSIDE_A_JOB,
    undefined,
    silent("npm ls", "it runs inside a job"),
  ],
  [
    "unmeasured, inside a job",
    "bunx cowsay a.txt",
    INSIDE_A_JOB,
    undefined,
    silent("bunx cowsay a.txt", "it runs inside a job"),
  ],
  [
    "left to a rule outside a job, inside one",
    "npm root",
    INSIDE_A_JOB,
    undefined,
    silent("npm root", "it runs inside a job"),
  ],
  [
    "written plain inside a job",
    "menisk run -- git push origin",
    INSIDE_A_JOB,
    "write it without menisk run",
    plain("menisk run -- git push origin"),
  ],
])("%s: %s", async (_, command, env, hook, explained) => {
  const reason = await told(machine, command, machine.repository, env);
  if (hook === undefined) expect(reason).toBeUndefined();
  else expect(reason).toContain(hook);
  // Given word by word, or as the one line the agent would write: the same answer.
  for (const words of [command.split(" "), [command]]) {
    const said = await machine.result(
      machine.start([...fromSources(), "explain", "--", ...words], { env }),
    );
    expect(said.output.slice(0, explained.length)).toBe(explained);
  }
});

test("a command is judged in the folder its line moved to, through both doors", async () => {
  mkdirSync(join(machine.repository, "web"), { recursive: true });
  const explained = async (line: string) =>
    (await machine.result(machine.start([...fromSources(), "explain", "--", line]))).output;
  const moved = "echo a && cd web && make site";
  expect(await told(machine, moved)).toContain("`make site` needs 4.0GB: put");
  expect(await explained(moved)).toStartWith("Your agent is told to queue make site:");
  const stayed = "echo a && make site && cd web";
  expect(await told(machine, stayed)).toBeUndefined();
  expect(await explained(stayed)).not.toContain("is told to queue");
});
