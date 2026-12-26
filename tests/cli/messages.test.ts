import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { EXIT_CODES } from "../../src/domain/exit-codes.ts";
import { until } from "../until.ts";
import { LISTENS } from "./listens-mark.ts";
import { MAIN, PIPE_HOLDS, sh, TestMachine, untilThere } from "./machine.ts";
import { NOT_GUARDED, UNREAD } from "./unread-ceiling-mark.ts";

/** The exit code of a job, which no other end gives. */
const JOB_CODE = 7;

/** Reads nothing until the test says, by `letRead`. */
const WAITS_TO_READ = `{ ${untilThere("$LOG.read")}; cat; }`;
/** Fills a pipe to its last byte, without making it one that never waits. */
const FILL = `head -c ${PIPE_HOLDS} /dev/zero | tr '\\0' .`;

/**
 * Makes the pipe it shares with Menisk one that never waits, as a program of Bun or Node may, fills it to its last byte,
 * and stays.
 */
const LEAVES_FULL = `
const { appendFileSync, writeSync } = require("node:fs");
void process.stderr;
for (const size of [4096, 1]) {
  try {
    while (writeSync(2, ".".repeat(size)) > 0);
  } catch {}
}
appendFileSync(process.env.LOG, "full\\n");
setInterval(() => {}, 1000);
`;

let machine: TestMachine;
beforeEach(() => {
  machine = new TestMachine();
});
afterEach(() => {
  // What a failed test left waiting ends with it.
  letRead();
  machine.endJob();
  return machine.stop();
});

const letRead = () => writeFileSync(`${machine.log}.read`, "");
const codeFile = () => `${machine.log}.code`;
const ended = () => existsSync(codeFile()) && readFileSync(codeFile(), "utf8").trim();

/**
 * A shell whose `"$@"` writes both outputs in one pipe, read by `reader`; `before` writes there first. What the shell
 * itself says, as of a program that a signal ended, does not go there: it would wait for the reader too.
 */
const piped = (reader: string, before = ":") => [
  "/bin/sh",
  "-c",
  `{ ${before}; "$@" 2>&1; echo $? > "$LOG.code"; } | ${reader}`,
  "sh",
];
/** `menisk run` that has a message to say before its job starts. */
const SAYS_ONE = [process.execPath, "--preload", UNREAD, MAIN, "run"];

/** The `menisk run` that holds a place, none once it is given back. */
const holder = () => machine.rows<{ pid: number }>("select pid from job")[0];

test("what is said after a job that left the pipe full is whole, and its place is given back meanwhile", async () => {
  const job = join(machine.home, "leaves-full.js");
  writeFileSync(job, LEAVES_FULL);
  const long = `${"x".repeat(PIPE_HOLDS)}-the-end`;
  const { wrapper, endLimit } = machine.underHeldLimitIn(
    piped(WAITS_TO_READ),
    "--",
    process.execPath,
    job,
    long,
  );
  await until(() => machine.logged().includes("full"));
  expect(holder()).toBeDefined();
  endLimit();
  await until(() => !holder());
  expect(ended()).toBe(false);
  letRead();
  const { output } = await machine.result(wrapper);
  expect(output).toMatch(/\.menisk: stopped after 0min .*x-the-end\n$/);
  expect(output).toContain(long);
  expect(ended()).toBe(String(EXIT_CODES.tooLong));
});

test("a job writes in a pipe that still waits for its reader after Menisk said something there", async () => {
  const size = 3 * PIPE_HOLDS;
  const child = machine.start([
    ...piped(WAITS_TO_READ),
    ...SAYS_ONE,
    ...sh(`echo started >> $LOG; head -c ${size} /dev/zero | tr '\\0' .`),
  ]);
  await until(() => machine.logged().includes("started"));
  letRead();
  const { output } = await machine.result(child);
  expect(output).toBe(`menisk: ${NOT_GUARDED}\n${".".repeat(size)}`);
  expect(ended()).toBe("0");
});

describe("a message that nobody takes", () => {
  test("does not hold the job, nor the end of a run that a signal asked for", async () => {
    // What cannot be said is said before the job starts, on a pipe that is full.
    machine.start([
      ...piped(WAITS_TO_READ, FILL),
      ...SAYS_ONE,
      ...sh(`echo started >> $LOG; ${untilThere("$LOG.end")}`),
    ]);
    await until(() => machine.logged().includes("started"));
    process.kill((await until(holder)).pid, "SIGTERM");
    expect(await until(ended)).toBe(String(EXIT_CODES.stopped));
  });

  test("keeps the program until a signal, once the job has ended, with the exit code of the job", async () => {
    machine.start([
      ...piped(WAITS_TO_READ, FILL),
      ...SAYS_ONE,
      ...sh(`${untilThere("$LOG.end")}; exit ${JOB_CODE}`),
    ]);
    const { pid } = await until(holder);
    machine.endJob();
    await until(() => !holder());
    expect(ended()).toBe(false);
    process.kill(pid, "SIGTERM");
    expect(await until(ended)).toBe(String(JOB_CODE));
  });

  test.each([
    // A key that cannot be read stops a command that hides a secret, before it takes a place.
    ["its key", ["--", "echo", "--password=not-one-of-mine"]],
    ["a word it does not know", ["--bogus", "--", "true"]],
    ["a word that is no number", ["--cost", "abc", "--", "true"]],
  ])(
    "ends a run that %s ended with the code of that error, when a signal comes",
    async (_what, args) => {
      writeFileSync(join(machine.home, ".menisk", "digest.key"), "short");
      machine.start([
        ...piped(WAITS_TO_READ, FILL),
        ...[process.execPath, "--preload", LISTENS, MAIN, "run", ...args],
      ]);
      const pid = await until(() => /listens (\d+)/.exec(machine.logged().join("\n"))?.[1]);
      process.kill(Number(pid), "SIGTERM");
      expect(await until(ended)).toBe(String(EXIT_CODES.forThePerson));
    },
  );

  test("is read by one who comes back after the signal", async () => {
    const child = machine.start([
      ...piped(WAITS_TO_READ, FILL),
      ...SAYS_ONE,
      ...sh(`echo started >> $LOG; ${untilThere("$LOG.end")}`),
    ]);
    await until(() => machine.logged().includes("started"));
    process.kill((await until(holder)).pid, "SIGTERM");
    await until(() => !holder());
    letRead();
    expect((await machine.result(child)).output).toContain(NOT_GUARDED);
  });

  test.each([
    ["its reader has gone", piped("true", "sleep 0.2")],
    ["it cannot be written", ["/bin/sh", "-c", '"$@" 2</dev/null; echo $? > "$LOG.code"', "sh"]],
  ])("leaves the job its exit code: %s", async (_why, shell) => {
    const { errors } = await machine.result(
      machine.start([...shell, ...SAYS_ONE, ...sh(`exit ${JOB_CODE}`)]),
    );
    expect(ended()).toBe(String(JOB_CODE));
    expect(errors).toBe("");
  });
});
