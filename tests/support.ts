import { Database } from "bun:sqlite";
import { expect } from "bun:test";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { version } from "../package.json";
import { type Clock, clock } from "../src/adapters/clock.ts";
import { Connections } from "../src/adapters/connections.ts";
import { machineOf, type Sensed } from "../src/adapters/machine.ts";
import {
  identityOf,
  rootOf,
  startTimes,
  stepJob,
  stopHeld,
  thisProcess,
} from "../src/adapters/processes.ts";
import { openQueue } from "../src/adapters/queue/queue-store.ts";
import { signalTo } from "../src/adapters/stop.ts";
import type { UsageStore } from "../src/adapters/usage-store.ts";
import { type Arrival, enterQueue, type Identity } from "../src/app/arrival.ts";
import { lineOf } from "../src/app/line-of.ts";
import { jobsOf } from "../src/app/queue-look.ts";
import { blocking } from "../src/app/while-busy.ts";
import {
  ACT_WAITS,
  type ActClock,
  type ActName,
  Acts,
  type ActTable,
  type Attempt,
} from "../src/domain/acts.ts";
import type { Reading, Span } from "../src/domain/awake.ts";
import type { Container } from "../src/domain/container.ts";
import type { Digest } from "../src/domain/digest.ts";
import { PATIENCE } from "../src/domain/end-of-place.ts";
import { isList, isObject } from "../src/domain/json.ts";
import { memoryWatch, type Strain } from "../src/domain/memory-watch.ts";
import type { PlaceBeside } from "../src/domain/place-beside.ts";
import { present } from "../src/domain/present.ts";
import type { ProcessIdentity, Roster } from "../src/domain/processes.ts";
import type { Machine } from "../src/domain/queue.ts";
import { hideLine } from "../src/domain/redaction.ts";
import type { HeldRefusal, RefusalKey } from "../src/domain/refusal.ts";
import type { Window } from "../src/domain/retention.ts";
import { NO_RECORD as NO_STOP_RECORD, type StopState } from "../src/domain/stop-record.ts";
import type { NewJob, QueueReading, Remembered, StoredQueue } from "../src/domain/stored-queue.ts";
import { displayOf, type Location, type ShownLine, type Task, taskOf } from "../src/domain/task.ts";
import { MINUTE, SECOND } from "../src/domain/units.ts";
import { NO_RECORD, type WaitRecord } from "../src/domain/wait-record.ts";

/** All a program that was started printed, once it has ended, and how it ended. */
export async function endOf(
  child: Pick<Bun.Subprocess<"ignore", "pipe", "pipe">, "stdout" | "stderr" | "exited">,
) {
  const [output, errors, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { output, errors, code };
}

/** Milliseconds after which a wait that a test should have ended is stopped. */
const STOP_BOUND = 15_000;

/** The stop of a waiting job, asked by the test, or in any case in the end: a broken rule fails a test, never spins it. */
export function boundedStop(): { stopped: Promise<NodeJS.Signals>; stop: () => void } {
  const asked = Promise.withResolvers<NodeJS.Signals>();
  const stop = () => asked.resolve("SIGTERM");
  setTimeout(stop, STOP_BOUND).unref();
  return { stopped: asked.promise, stop };
}

/** Where no job can wait beside the queue: for a test whose queue answers. */
export const NO_PLACE_BESIDE: PlaceBeside = { take: () => "impossible" };

/** A digest that needs no key: the length of the value, so equal values are equal and none gives itself back. */
export const FAKE_DIGEST: Digest = (value) => value.length.toString(16).padStart(12, "0");

/** The task of a command written as an agent writes it, in a place. */
export const taskFor = (command: readonly string[], where: Location): Task =>
  taskOf(hideLine(lineOf(command), FAKE_DIGEST), where);

/** A place outside of every repository. */
export const NOWHERE: Location = { repository: undefined, folder: "/" };

/** A task whose one word is `word`, for a test that only needs a task to exist. */
export const taskNamed = (word: string): Task => taskFor([word], NOWHERE);

/** The line a store shows of a command, secrets hidden. */
export const shownAs = (command: readonly string[]): ShownLine =>
  displayOf(hideLine(lineOf(command), FAKE_DIGEST));

/** The processes that stand for the `menisk run` of a row, until `endRuns`. */
const standIns: Bun.Subprocess[] = [];

/**
 * A live `menisk run` of its own for a row, as every row of a queue has: a process that waits on the pipe of this
 * one, so it never outlives it.
 */
export function runOfItsOwn(): ProcessIdentity {
  const child = Bun.spawn(["cat"], { stdin: "pipe", stdout: "ignore" });
  standIns.push(child);
  return present(identityOf(child.pid), "identity of a process just started");
}

/** Ends the processes `runOfItsOwn` started, and waits for it: until then each still counts among those of the machine. */
export async function endRuns(): Promise<void> {
  const ended = standIns.splice(0);
  for (const child of ended) child.kill("SIGKILL");
  await Promise.all(ended.map((child) => child.exited));
}

/** The pid and start of a `menisk run` that is gone: no process has them. */
export const GONE_RUN = { pid: 2_147_483_000, born: "not any process" };

/** The command of a job whose run is `GONE_RUN`: no process has it either. */
export const GONE_COMMAND = { pid: GONE_RUN.pid + 1, born: "not any command" };

/**
 * Where the three clocks of the tests start. They are far apart on purpose: a value read from the wrong clock, or
 * written in the wrong column, is off by days or years and cannot pass for the right one.
 */
export const ORIGIN = { wall: 1_800_000_000_000, awake: 100_000_000, local: 5_000 };

/** A reading `ms` after the origin, on the three clocks: while a machine is awake, they run alike. */
export const readingAt = (ms: number): Reading => ({
  wall: ORIGIN.wall + ms,
  awake: ORIGIN.awake + ms,
  local: ORIGIN.local + ms,
});

/** A span whose clocks differ, so that a test sees which one is read. */
export const awakeSpan = (ms: number): Span => spanOf(ms * 1000, ms);

/** Milliseconds of processor each of the two commands of `BURNS_TWICE` uses at least. */
const BURNT = 200;
/**
 * A script of two commands side by side, each using `BURNT` of processor by its own count, whatever the load of the
 * machine, and both waited for: neither alone, nor the shell, reaches twice that.
 */
export const BURNS_TWICE = (() => {
  const burn = `${process.execPath} -e 'const used = () => { const u = process.cpuUsage(); return u.user + u.system; }; while (used() < ${BURNT} * 1000) {}'`;
  return `${burn} & ${burn} & wait`;
})();
/**
 * The figure of a run of `BURNS_TWICE`: at least what both commands used, and under twice that, so that one counted
 * twice is seen. Waiting adds no processor time, so a loaded machine stays under it.
 */
export function expectBurntTwice(figure: unknown): void {
  expect(figure).toBeGreaterThanOrEqual(2 * BURNT);
  expect(figure).toBeLessThan(4 * BURNT);
}

/** A job that lived, as its history is written. */
export const remembered = (given: Partial<Remembered> = {}): Remembered => ({
  task: taskNamed("run tests here"),
  session: 100,
  class: "tests",
  outcome: "passed",
  waited: awakeSpan(5),
  ran: awakeSpan(100),
  peak: 0.4,
  estimate: 0.5,
  strain: null,
  peakedAwake: null,
  pressureAtStart: null,
  processor: null,
  ...given,
});

/** The window of the rows stamped from `at` on, however far ahead: for a test of what is kept of a row. */
export const stampedFrom = (at: number): Window => ({
  since: at - 1,
  until: Number.MAX_SAFE_INTEGER,
});
export const EVER = stampedFrom(1);

/** What passed in a span, as each clock tells it: `awake` is null for a span that no awake clock measured. */
export const spanOf = (wall: number, awake: number | null = wall): Span => ({ wall, awake });

/** How many readings a test clock allows: a loop that never ends fails the test instead of hanging it. */
const READ_LIMIT = 100;

/** The awake part of a reading of the real clock, which every machine the tests run on reads. */
export function awakeOf(reading: Reading): number {
  if (reading.awake === null) throw new Error("the real clock did not read the awake time");
  return reading.awake;
}

/**
 * A clock that moves only when told: the machine runs (all clocks), sleeps, or has its calendar set. A sleep moves the
 * calendar and the clock of the process but not the awake clock: the worst case of the two systems, since on Linux
 * the clock of the process counts a sleep, and a rule that drops the awake clock would then count it again.
 */
export interface TestClock extends Clock {
  run(ms: number): void;
  /** The machine sleeps `ms`: the calendar and the clock of the process move, the awake clock does not. */
  sleep(ms: number): void;
  /** The calendar is set `ms` forward (negative: back): nothing else moves. */
  setCalendar(ms: number): void;
  /** The awake clock cannot be read from now on, as a `Clock` says it after a failure. */
  lose(): void;
}

export function testClock(from: Reading = readingAt(0), mostReads = READ_LIMIT): TestClock {
  let reading: Reading = { ...from };
  let unread: string | undefined;
  let reads = 0;
  return {
    get unread() {
      return unread;
    },
    now() {
      reads += 1;
      if (reads > mostReads)
        throw new Error(`the test clock was read more than ${mostReads} times`);
      return { ...reading, awake: unread === undefined ? reading.awake : null };
    },
    run(ms) {
      const awake = reading.awake === null ? null : reading.awake + ms;
      reading = { wall: reading.wall + ms, awake, local: reading.local + ms };
    },
    sleep(ms) {
      reading = { ...reading, wall: reading.wall + ms, local: reading.local + ms };
    },
    setCalendar(ms) {
      reading = { ...reading, wall: reading.wall + ms };
    },
    lose() {
      unread = "the awake clock cannot be read";
    },
  };
}

/** The reading that the calendar puts `wallAgo` milliseconds before another and the machine `awakeAgo`: it slept between. */
export const readingSlept = (
  wallAgo: number,
  awakeAgo: number,
  from: Reading = clock.now(),
): Reading => ({
  wall: from.wall - wallAgo,
  awake: from.awake === null ? null : from.awake - awakeAgo,
  local: from.local - awakeAgo,
});

/** The reading `ago` milliseconds before another: while a machine is awake, the clocks run alike. */
export const readingAgo = (ago: number, from: Reading = clock.now()): Reading =>
  readingSlept(ago, ago, from);

/** A job of `LEFT_LIMIT_MINUTES` whose run is `GONE_RUN`, started `startedAgo` milliseconds before `now`. */
export const leftJob = (startedAgo: number, now: Reading = clock.now()) => ({
  ...GONE_RUN,
  session: 1,
  class: "tests",
  task: taskNamed("left"),
  line: shownAs(["sleep", "99"]),
  folder: "/",
  content: null,
  priority: false,
  defaultCost: 1,
  weight: 1,
  timeout: LEFT_LIMIT_MINUTES,
  queuedAt: now.wall - startedAgo,
  queuedAwake: now.awake === null ? null : now.awake - startedAgo,
});

/** The limit, in minutes, of the jobs that tests leave behind. */
export const LEFT_LIMIT_MINUTES = 1;
/** Past the last wait by more than a clock reading can undo. */
const MARGIN = 5_000;
/** How long ago a job of that limit started when the last wait after it has passed too. */
export const PAST_LAST_WAIT_AGO = LEFT_LIMIT_MINUTES * MINUTE + PATIENCE.lastWait + MARGIN;
/** How long ago it started when its limit has passed and its place is not free yet. */
export const OVER_ITS_LIMIT_AGO = LEFT_LIMIT_MINUTES * MINUTE + MARGIN;

/** A job of this process as it is before it queues, for a test that only needs one to exist. */
export const identity = (given: Partial<Identity> = {}): Identity => ({
  ...thisProcess(),
  session: 1,
  class: "other",
  task: taskNamed("task"),
  line: shownAs(["true"]),
  folder: "/",
  priority: false,
  defaultCost: 1,
  timeout: 1,
  ...given,
});

/** The row of such a job, queued now, of a run of its own unless said: its weight is its default cost unless said. */
export const newJob = (given: Partial<NewJob> = {}): NewJob => ({
  ...identity(given.pid === undefined ? runOfItsOwn() : {}),
  content: null,
  queuedAt: Date.now(),
  queuedAwake: clock.now().awake,
  weight: given.defaultCost ?? identity().defaultCost,
  ...given,
});

/** The item of a list at an index. */
export const at = <T>(list: readonly T[], index: number): T =>
  present(list[index], `item ${index} in a list of ${list.length}`);

/**
 * Bytes a test's process takes to be told from the rest of its job: a shell or a waiting perl weighs some MB. No more,
 * since a machine that has none free takes seconds to find hundreds of MB.
 */
export const TOLD_BY_WEIGHT = 50_000_000;

/** The version `count` minors after the one of this program, whatever it is. */
export function minorsAfterThisOne(count: number): string {
  const [major, minor] = version.split(".").map(Number);
  return `${present(major, "major version")}.${present(minor, "minor version") + count}.0`;
}

/** The objects of a parsed JSON list: a JSON that holds anything else there is not the one a test expects. */
export function jsonObjects(value: unknown): Record<string, unknown>[] {
  if (!isList(value) || !value.every(isObject)) throw new Error("there is no list of objects");
  return value;
}

/** What a parsed JSON holds at a path of keys and indexes: unknown until a test narrows it, undefined where there is nothing. */
export function jsonAt(value: unknown, ...path: (string | number)[]): unknown {
  let here = value;
  for (const step of path) {
    if (typeof step === "number") here = isList(here) ? here[step] : undefined;
    else here = isObject(here) ? here[step] : undefined;
  }
  return here;
}

/** The text at a path of a parsed JSON; a JSON that holds another thing there is not the one a test expects. */
export function stringAt(value: unknown, ...path: (string | number)[]): string {
  const found = jsonAt(value, ...path);
  if (typeof found !== "string") throw new Error(`there is no text at ${path.join(".")}`);
  return found;
}

/** The keys of the object at a path of a parsed JSON, in order; none where there is no object. */
export function keysAt(value: unknown, ...path: (string | number)[]): string[] {
  const found = jsonAt(value, ...path);
  return isObject(found) ? Object.keys(found) : [];
}

const REPOSITORY = join(import.meta.dir, "..");
const BIOME = join(REPOSITORY, "node_modules", ".bin", "biome");
const BIOME_CONFIG = "biome.json";
const PLUGIN_FOLDER = "biome";
/** A line of the GitHub reporter of Biome: the file it speaks of, and what it says. */
const DIAGNOSTIC_LINE = /^::error [^\n]*?file=([^,]+),[^\n]*?::(.*)$/gm;
/** What a Grit plugin of the repository tells when it flags something. */
const PLUGIN_MESSAGE = /register_diagnostic\([^)]*message="([^"]+)"/;

/** What Biome says of a file: where, and what. */
export interface Diagnostic {
  file: string;
  message: string;
}

/**
 * What Biome says of files written in a copy of the configuration of the repository and of its plugins, in the folder
 * for temporary files: the overrides of the configuration reach files by their path, and nothing is ever written
 * inside the repository. The paths are those of the files, from the root of the copy.
 */
export function lintInCopy(files: Record<string, string>): Diagnostic[] {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "menisk-biome-")));
  try {
    copyFileSync(join(REPOSITORY, BIOME_CONFIG), join(folder, BIOME_CONFIG));
    mkdirSync(join(folder, PLUGIN_FOLDER));
    for (const plugin of readdirSync(join(REPOSITORY, PLUGIN_FOLDER)))
      copyFileSync(join(REPOSITORY, PLUGIN_FOLDER, plugin), join(folder, PLUGIN_FOLDER, plugin));
    for (const [name, source] of Object.entries(files)) {
      mkdirSync(dirname(join(folder, name)), { recursive: true });
      writeFileSync(join(folder, name), `${source}\n`);
    }
    const run = Bun.spawnSync([BIOME, "lint", ".", "--reporter=github"], {
      cwd: folder,
      env: { ...process.env, NO_COLOR: "1" },
    });
    // Stopped before it answered (the test took too long): nothing it says, or does not say, is a diagnostic.
    if (run.exitCode === null) throw new Error(`Biome was ended by ${run.signalCode}`);
    return [...run.stdout.toString().matchAll(DIAGNOSTIC_LINE)].map(([, file, message]) => ({
      file: relative(folder, file ?? ""),
      message: message ?? "",
    }));
  } finally {
    rmSync(folder, { recursive: true });
  }
}

/** What a Grit plugin of the repository says when it flags something: read in the plugin, never written twice. */
export function messageOf(plugin: string): string {
  const source = readFileSync(join(REPOSITORY, PLUGIN_FOLDER, plugin), "utf8");
  return present(PLUGIN_MESSAGE.exec(source)?.[1], `the message of ${plugin}`);
}

export const FLAGGED = "flagged";
export const FINE = "fine";
/** Sources to lint by their path in the copy: each with whether the rule under test must flag it, and its text. */
export type Fixtures = Record<string, [string, string]>;

/** The fixtures that the plugin flags, by its own message. */
export function flaggedBy(plugin: string, fixtures: Fixtures): string[] {
  const message = messageOf(plugin);
  const sources = Object.fromEntries(
    Object.entries(fixtures).map(([name, [, source]]) => [name, source]),
  );
  return [
    ...new Set(
      lintInCopy(sources)
        .filter((diagnostic) => diagnostic.message === message)
        .map(({ file }) => file),
    ),
  ].sort();
}

/** The names of the fixtures that are of one kind, sorted. */
export const namedAs = (fixtures: Fixtures, kind: string) =>
  Object.entries(fixtures)
    .filter(([, [is]]) => is === kind)
    .map(([name]) => name)
    .sort();

/**
 * The `Acts` of a test, built the way the program's are (`src/cli/process-acts.ts`) with the table of the program and
 * the real clock, unless the test gives its own: a short table goes to every store and every executor of the test,
 * so a wait is written in one place at runtime too. A test never shares one with another. It records nothing, unless
 * the test gives its own record.
 */
export function testActs({
  table = ACT_WAITS,
  clock: at = clock,
  record = NO_RECORD,
}: {
  table?: ActTable;
  clock?: ActClock;
  record?: WaitRecord;
} = {}): Acts<ActName> {
  return new Acts({ table, clock: at, record });
}

/**
 * One process that opens the queue, for a test: its own `Connections`, the one registry a process has. Two registries
 * may contend with each other, as two processes do, and a test never builds one beside a holder that is another
 * process (a child it spawned): a second connection that met a busy lock breaks the first on the system SQLite of
 * macOS. Nothing but this makes a `Connections` in the tests (`architecture.test.ts` holds it).
 */
export function simulatedProcess(
  options?: ConstructorParameters<typeof Connections>[0],
): Connections {
  return new Connections(options);
}

/** The attempt of a blocking act of the program's table, for a test that calls a connection on its own. */
export function attemptOf(name: ActName = "runPoll"): Attempt {
  return testActs().run(name, (act) => act.attempt());
}

/** The one blocking act of a test: an act of the program's table, run by the executor of the program. */
function inBlockingAct<T>(name: ActName, run: (attempt: Attempt) => T): T {
  return testActs().run(name, (act) => blocking(act, run));
}

/**
 * Runs `work` as one act of a store, with the budget of a poll of the program: for a test that reads or writes a store
 * outside the acts of the program, where every method of a store needs one.
 */
export function inAct<T>(
  store: { writeAct<R>(attempt: Attempt, work: () => R): R },
  work: () => T,
): T {
  return inBlockingAct("runPoll", (attempt) => store.writeAct(attempt, work));
}

/** How long a test waits for the program that writes in a queue file it reads, in milliseconds. */
const WRITER_WAIT = 5 * SECOND;

/** Reads a queue file as it is now, for what the program does not say: undefined while the queue is not made. */
export function queueRows<T>(file: string, sql: string): T[] | undefined {
  if (!existsSync(file)) return undefined;
  const db = new Database(file, { readonly: true });
  try {
    db.run(`pragma busy_timeout = ${WRITER_WAIT}`);
    // The file lies a moment before its schema, which is made in one act: no table is no queue yet.
    if (db.query("select 1 from sqlite_master").get() === null) return undefined;
    return db.query<T, []>(sql).all();
  } finally {
    db.close();
  }
}

/** A row that says where a job keeps its processes. */
export interface ContainerRow {
  jobId: number;
  value: string;
}
/** Asks for them as the table of a queue file holds them, those whose job is gone included: the port never shows one. */
export const CONTAINER_ROWS = "select job_id as jobId, value from job_container";
/** The rows of `CONTAINER_ROWS` in the queue of a file, which must be there. */
export const containerRows = (file: string): ContainerRow[] =>
  present(queueRows<ContainerRow>(file, CONTAINER_ROWS), "queue in the file");

/** Every job a queue holds, waiting or not: inside an act of the store. */
export const storedJobs = (from: Pick<QueueReading, "jobs">) =>
  jobsOf({ running: from.jobs.running(), waiting: from.jobs.waiting() });

/** The one blocking act of a test, on a reading of the queue: a look, under the shared lock. */
export function inReadAct<T>(reading: QueueReading, work: () => T): T {
  return inBlockingAct("history", (attempt) => reading.readAct(attempt, work));
}

/** The same, for the index of usage. */
export function inUsageAct<T>(store: UsageStore, work: () => T): T {
  return inBlockingAct("usage", (attempt) => store.act(attempt, work));
}

/** What the memory of a command shows when it never went above the memory of the machine. */
export const NO_STRAIN: Strain = { above: 0, pressureAtPeak: undefined };

/**
 * Waiting jobs as `viewOf` hands them over: the places of a fixture, from 1, in the order given. It assumes a
 * fixture already in the order the queue serves it; `placesIn` is the rule, tested on its own.
 */
export const placed = <J extends object>(jobs: readonly J[]): (J & { place: number })[] =>
  jobs.map((job, at) => ({ ...job, place: at + 1 }));

/** An error as SQLite raises it: its message and its code, which is all that `failureOf` reads. */
export function sqliteError(code: string): Error {
  return Object.assign(new Error("failed"), { code });
}

/** A refusal that began `ago` milliseconds back and whose key still waits: as a poll keeps it. */
export function refusedSince(ago: number, key: RefusalKey, weight: number): HeldRefusal {
  const now = clock.now();
  return { ...key, since: readingAgo(ago, now), seen: now, weight };
}

/** The watch of a command whose machine tells no ceiling: it keeps the peak and judges nothing. */
export const unguarded = () => memoryWatch({ ceiling: () => undefined, pressure: () => undefined });

/** One KILL of the stop of a job, as a sweep gives it (`stepJob`), with no record. */
export function forceOnce(
  container: Container | null,
  command: ProcessIdentity | null,
  roster: Roster,
): void {
  stepJob(container, command, roster, { before: undefined, step: "kill", at: clock }).send();
}

/** The stop of a command without a container, as the program makes it, for a test that ends what it started. */
export function stopTree(root: ProcessIdentity, grace: number): Promise<StopState | undefined> {
  return stopHeld(
    () => rootOf(root),
    (pid, name) => signalTo(pid, name),
    grace,
    () => {},
    NO_STOP_RECORD,
  );
}

/** What a system tells of a 16 GB Mac at rest: with no mode chosen, it makes `MACHINE`. */
export const SENSED: Sensed = {
  hardware: { memory: 16, cores: 10 },
  pressure: "normal",
  lendsMemory: true,
};
/** 16 GB of which the jobs may book 13.6. */
export const MACHINE: Machine = machineOf(SENSED, undefined);
/** Two of these never run together on `MACHINE`. */
export const HEAVY = 11;

/** A process on the queue that counts its write acts, and can be made to lag behind another before one. */
export type CountingStore = StoredQueue & {
  writes: number;
  beforeWrite: (() => void) | undefined;
};

export function countingStore(path: string, connections: Connections): CountingStore {
  const store = openQueue(path, connections);
  const counting: CountingStore = {
    ...store,
    writes: 0,
    beforeWrite: undefined,
    writeAct<T>(attempt: Attempt, work: () => T): T {
      counting.writes += 1;
      counting.beforeWrite?.();
      return store.writeAct(attempt, work);
    },
  };
  return counting;
}

/** What a job that arrives says of itself: the job it was started by, and the files it is about. */
export interface Coming {
  /** The `menisk run` that asks, this process unless said. */
  run?: ProcessIdentity | undefined;
  /** The row the variables of the job name; no `menisk run` is named. */
  parent?: number | undefined;
  content?: string | null;
}

export const arrivalOf = ({ run, parent, content }: Coming = {}): Promise<Arrival> =>
  enterQueue({
    identity: identity(run && { pid: run.pid, born: run.born }),
    givenCost: null,
    ofWrapper: false,
    parent: { run: undefined, id: parent },
    fresh: false,
    readContent: async () => (content ? { key: content, name: content } : undefined),
  });

/** Those of `pids` that are still processes. */
export const alive = (pids: number[]) => pids.filter((pid) => startTimes(pids).has(pid));

/** What a hook is sent before a shell command, the fields Menisk reads. */
export const bashCall = (cwd: string, command: string) =>
  JSON.stringify({ cwd, tool_name: "Bash", tool_input: { command } });
