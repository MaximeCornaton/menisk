import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { isObject, parseJson } from "../../src/domain/json.ts";
import { bashCall, jsonAt, stringAt } from "../support.ts";
import { MAIN, TestMachine } from "./machine.ts";
import { reasonLines } from "./reason-lines.ts";

/** Every command of npm is heavy here, so the hook tells of one unless something keeps it quiet. */
const RULES = [
  {
    class: "forbidden",
    why: "never here",
    match: "^npm publish",
    cost: 4,
    timeout: 5,
    cached: false,
    refused: "unless-allowed",
  },
  { class: "npm", why: "large", match: "^(\\S*/)?npm ", cost: 4, timeout: 5, cached: false },
];

/**
 * A rule of the person, and a command that Claude Code 2.1.290 denies by it, plain and behind the queue. The other
 * shapes of a line are held on the pure rule, in tests/domain/person-rules.test.ts.
 */
const ROWS: readonly (readonly [rule: string, plain: string, queued: string])[] = [
  ["npm root --w2 *", "npm root --w2", "menisk run {}-- npm root --w2"],
  [
    "NODE_ENV=test npm root --u12*",
    "NODE_ENV=test npm root --u12",
    "NODE_ENV=test menisk run {}-- npm root --u12",
  ],
  [
    "NODE_ENV=test npm root --u12*",
    "NODE_ENV=test npm root --u12",
    "menisk run {}-- NODE_ENV=test npm root --u12",
  ],
  ["time npm root --u10*", "time npm root --u10", "time menisk run {}-- npm root --u10"],
  ["npm root --u13 'a b'*", "npm root --u13 'a b'", "menisk run {}-- npm root --u13 'a b'"],
  [
    "npm root --u15 > /dev/null",
    "npm root --u15 > /dev/null",
    "menisk run {}-- npm root --u15 > /dev/null",
  ],
  ["echo  t09  x*", "echo t09 x", "menisk run {}-- echo t09 x"],
  ["echo t12 \\* x", "echo t12 \\* x", "menisk run {}-- echo t12 \\* x"],
  ["npm * | tail*", "npm --version | tail -1", "menisk run {}-- npm --version | tail -1"],
  ["echo t06", "echo t06 2>&1", "menisk run {}-- echo t06 2>&1"],
  ["npm root:*", "timeout 5 npm root", "menisk run {}-- timeout 5 npm root"],
  ["npm root", "npm root", '"$HOME/.local/bin/menisk" run {}-- npm root'],
  ["npm root", "sudo -n npm root", "setsid menisk run {}-- npm root"],
  [
    "npm run build | tail*",
    "cd sub && npm run build 2>&1 | tail -1",
    "cd sub && menisk run {}-- npm run build 2>&1 | tail -1",
  ],
];

const OPTIONS = ["", "--cost 2 ", "--fresh --priority --allow-refused ", "--timeout 5 --cost 0.1 "];

let machine: TestMachine;
beforeEach(() => {
  machine = new TestMachine(RULES);
});
afterEach(() => machine.stop());

function deny(folder: string, ...patterns: string[]) {
  mkdirSync(join(folder, ".claude"), { recursive: true });
  writeFileSync(
    join(folder, ".claude", "settings.json"),
    JSON.stringify({ permissions: { deny: patterns.map((pattern) => `Bash(${pattern})`) } }),
  );
}

/** The reason the hook refuses a command with, undefined when it lets it through. */
async function told(command: string, cwd = machine.repository, env: Record<string, string> = {}) {
  const input = bashCall(cwd, command);
  const { output, errors, code } = await machine.result(
    machine.start([process.execPath, MAIN, "hook"], { input, env }),
  );
  expect([errors, code]).toEqual(["", 0]);
  if (output === "") return undefined;
  const answer = parseJson(output);
  if (!isObject(answer)) throw new Error("not an answer");
  return stringAt(jsonAt(answer, "hookSpecificOutput"), "permissionDecisionReason");
}

const AROUND = "may go around a deny or ask rule of yours: write it without menisk run";

test.each(ROWS)("a deny rule %p keeps %p out of the queue, and %p", async (rule, plain, queued) => {
  deny(machine.home, rule);
  expect(await told(plain)).toBeUndefined();
  for (const options of OPTIONS) {
    expect(await told(queued.replace("{}", options))).toContain(AROUND);
  }
});

test("without a rule of the person a heavy command is told, and its queued form passes", async () => {
  expect(await told("npm root")).toContain("put ");
  expect(await told("menisk run -- npm root")).toBeUndefined();
  expect(await told("menisk run -- git push")).toBeUndefined();
});

test("a queued form of a command of any program is refused when a rule speaks of it", async () => {
  deny(machine.home, "git push *");
  expect(await told("menisk run -- git push origin")).toContain(AROUND);
});

test("a queued form is looked at though it follows a command of the line", async () => {
  deny(machine.home, "git push *");
  expect(await told("npm x && menisk run -- git push origin")).toContain(AROUND);
});

test("a queued form is refused though the file of the queue cannot be read", async () => {
  deny(machine.home, "git push *");
  writeFileSync(join(machine.home, ".menisk", "queue.db"), "not a database");
  const reason = await told("npm root && menisk run -- git push origin");
  expect(reason).toContain(AROUND);
  expect(reason).not.toContain("put ");
});

test("inside a job a queued form is refused, and no command is told to be queued", async () => {
  deny(machine.home, "git push *");
  const inside = (command: string) => told(command, machine.repository, { MENISK_JOB: "1" });
  expect(await inside("npm root && menisk run -- git push origin")).toContain(AROUND);
  expect(await inside("npm root")).toBeUndefined();
});

test("explain reads a command past its variables, as the hook does, whatever their values name", async () => {
  expect(await said("explain", "--", "CACHE=/tmp/cache", "npm", "root")).toContain(
    "Your agent is told to queue CACHE=/tmp/cache npm root",
  );
});

test.each(["npm test && menisk run -- git status", "npm x; npm y", "npm x && npm y"])(
  "a rule that holds && or ; matches no command: %p",
  async (pattern) => {
    deny(machine.home, pattern);
    expect(await told("menisk run -- git status")).toBeUndefined();
    expect(await told("npm test")).toContain("put ");
  },
);

test("a rule of the folder the session started in holds after a cd, without git", async () => {
  const project = join(machine.home, "project");
  const sub = join(project, "sub");
  mkdirSync(sub, { recursive: true });
  deny(project, "npm root");
  const env = { CLAUDE_PROJECT_DIR: project };
  expect(await told("menisk run -- npm root", sub)).toBeUndefined();
  expect(await told("menisk run -- npm root", sub, env)).toContain(AROUND);
  expect(await told("cd sub && npm root", project, env)).toBeUndefined();
});

/** What a command of Menisk says to a person, in the folder of the repository. */
async function said(...args: string[]) {
  // In a terminal: `status` says the rules to a person only.
  const { output, code } = await machine.result(machine.inTerminalWith({ NO_COLOR: "1" }, ...args));
  expect(code).toBe(0);
  return output.replaceAll(/\s+/g, " ");
}

test("explain says which rule keeps a command from the queue, and never to queue it", async () => {
  deny(machine.home, "npm root");
  const told = await said("explain", "--", "npm", "root");
  expect(told).toContain(
    "Your agent is not told to queue npm root: your rule npm root in ~/.claude/settings.json may speak of it",
  );
  expect(told).toContain("rules read");
  expect(told).not.toContain("menisk run -- npm root");
  expect(await said("explain", "--", "npm", "ci")).not.toContain("may speak of it");
});

test("explain takes no text among the words of a command for a queued form", async () => {
  deny(machine.home, "git push *");
  const words = ["git", "commit", "-m", "doc; menisk run -- git push origin"];
  expect(await said("explain", "--", ...words)).not.toContain("is told to write");
});

test("explain says of a queued form what the hook tells of it", async () => {
  deny(machine.home, "npm *");
  expect(await said("explain", "--", "menisk", "run", "--", "npm", "root")).toContain(
    "Your agent is told to write menisk run -- npm root without menisk run: your rule npm * in ~/.claude/settings.json may speak of it",
  );
  expect(await said("explain", "--", "menisk", "run", "--", "npm", "publish")).toContain(
    "is refused",
  );
});

const GOES_AROUND = ": a queued command goes around what refuses or asks there.";

test.each(["status", "install", "explain -- npm root"])(
  "%p names each file of rules that is not read",
  async (command) => {
    mkdirSync(join(machine.home, ".claude"), { recursive: true });
    writeFileSync(join(machine.home, ".claude", "settings.local.json"), "// not JSON");
    const file = "~/.claude/settings.local.json";
    expect(await said(...command.split(" "))).toContain(
      `Menisk does not read ${file}${GOES_AROUND}`,
    );
  },
);

/** Where a pipe may stand in the way of the hook, and what must be written for it to be looked at there. */
const PIPES: readonly (readonly [pipe: string, written: Readonly<Record<string, string>>])[] = [
  [".claude/settings.local.json", {}],
  ["named/commondir", { ".git": "gitdir: named\n" }],
];

// The hook is a process of its own: one that reads the pipe ends with the limit of the test, and with the machine.
test.each(PIPES)("a pipe at %p does not hang the hook", async (pipe, written) => {
  const project = join(machine.home, "project");
  mkdirSync(dirname(join(project, pipe)), { recursive: true });
  for (const [path, text] of Object.entries(written)) writeFileSync(join(project, path), text);
  expect(Bun.spawnSync(["mkfifo", join(project, pipe)]).exitCode).toBe(0);
  expect(await told("npm root", project)).toContain("put ");
});

describe("a rule of rules.json is answered first", () => {
  const REFUSED = reasonLines("`npm publish` is refused: never here").join("\n");

  test("plain, though a rule of the person speaks of the command too", async () => {
    deny(machine.home, "npm publish *");
    expect(await told("npm publish")).toBe(REFUSED);
  });

  test.each(OPTIONS)("queued, when a rule of the person speaks of it, with %p", async (options) => {
    deny(machine.home, "npm publish *");
    expect(await told(`menisk run ${options}-- npm publish`)).toContain("is refused: never here");
  });

  test("and left to menisk run when no rule of the person speaks of it", async () => {
    expect(await told("menisk run -- npm publish")).toBeUndefined();
  });
});
