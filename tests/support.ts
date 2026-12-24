import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, posix, relative, sep } from "node:path";
import { version } from "../package.json";
import { type Clock, clock } from "../src/adapters/clock.ts";
import { type Connection, Connections, type Place } from "../src/adapters/connections.ts";
import { type QueueReading, QueueStore } from "../src/adapters/queue-store.ts";
import { system } from "../src/adapters/system.ts";
import type { UsageStore } from "../src/adapters/usage-store.ts";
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
import { PATIENCE } from "../src/domain/end-of-place.ts";
import { isList, isObject } from "../src/domain/json.ts";
import type { Strain } from "../src/domain/memory-watch.ts";
import { present } from "../src/domain/present.ts";
import { MINUTE } from "../src/domain/rule.ts";
import { NO_RECORD, type WaitRecord } from "../src/domain/wait-record.ts";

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

export function testClock(from: Reading = readingAt(0)): TestClock {
  let reading: Reading = { ...from };
  let unread: string | undefined;
  let reads = 0;
  return {
    get unread() {
      return unread;
    },
    now() {
      reads += 1;
      if (reads > READ_LIMIT)
        throw new Error(`the test clock was read more than ${READ_LIMIT} times`);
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
  task: "left",
  line: "sleep 99",
  folder: "/",
  content: null,
  priority: false,
  defaultCost: 1,
  givenCost: null,
  timeout: LEFT_LIMIT_MINUTES,
  queuedAt: now.wall - startedAgo,
  queuedAwake: now.awake === null ? null : now.awake - startedAgo,
});

/** The limit, in minutes, of the jobs that tests leave behind. */
export const LEFT_LIMIT_MINUTES = 1;
/** Past the last wait by more than a clock reading can undo. */
const MARGIN = 5_000;
/** How long ago a job of that limit started when its place is free by the sweep's rule, and its command lives. */
export const PLACE_FREED_AGO = LEFT_LIMIT_MINUTES * MINUTE + PATIENCE.lastWait + MARGIN;
/** How long ago it started when its limit has passed and its place is not free yet. */
export const OVER_ITS_LIMIT_AGO = LEFT_LIMIT_MINUTES * MINUTE + MARGIN;

/** The item of a list at an index. */
export const at = <T>(list: readonly T[], index: number): T =>
  present(list[index], `item ${index} in a list of ${list.length}`);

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
/** A line of the GitHub reporter of Biome: the file it speaks of (escaped as a property is), and what it says. */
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
      file: relative(folder, decodeURIComponent(file ?? ""))
        .split(sep)
        .join(posix.sep),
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

/** The rules of a stylesheet, each with the at-rules it stands in (comments left out). */
export function rulesOf(
  css: string,
): { within: string[]; selector: string; declarations: string[] }[] {
  const rules: { within: string[]; selector: string; declarations: string[] }[] = [];
  const open: string[] = [];
  let text = "";
  for (const char of css.replace(/\/\*[\s\S]*?\*\//g, "")) {
    if (char === "{") {
      open.push(text.trim());
      text = "";
    } else if (char === "}") {
      const selector = open.pop() ?? "";
      const declarations = text
        .split(";")
        .map((one) => one.replace(/\s+/g, " ").replace(/\( /g, "(").replace(/ \)/g, ")").trim())
        .filter(Boolean);
      if (declarations.length) rules.push({ within: [...open], selector, declarations });
      text = "";
    } else text += char;
  }
  return rules;
}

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
  options: Partial<ConstructorParameters<typeof Connections>[0]> = {},
): Connections {
  return new SimulatedProcess({ system, ...options });
}

/** What the simulated processes opened and `removeFolder` has not closed yet. */
const simulated: Connection[] = [];

class SimulatedProcess extends Connections {
  override open(path: string, place: Place): Connection {
    const connection = super.open(path, place);
    simulated.push(connection);
    return connection;
  }
}

/**
 * Removes the folder of a test whose processes were simulated here: they end first, as a real process would, and let
 * their files go, without which Windows removes none of them.
 */
export function removeFolder(folder: string): void {
  for (const connection of simulated.splice(0)) connection.close();
  rmSync(folder, { recursive: true });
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

/**
 * A store that is also looked at as a reading: for a test that writes a queue and shows it, where a queue in memory has
 * no file to open twice (a process opens one connection to a file, so a reader beside the writer cannot be).
 */
export class SeenStore extends QueueStore implements QueueReading {
  readAct<T>(attempt: Attempt, work: () => T): T {
    return this.writeAct(attempt, work);
  }
}

/** The same, for a reading of the queue. */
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
 * Jobs of one lane as `viewOf` hands them over: the places of a fixture, from 1, in the order given. It assumes a
 * fixture of one lane, already in the order the lane serves it; `placesIn` is the rule, tested on its own.
 */
export const placed = <J extends object>(jobs: readonly J[]): (J & { place: number })[] =>
  jobs.map((job, at) => ({ ...job, place: at + 1 }));

/** The result codes that a test gives an error, with their numbers (sqlite3.h). */
const SQLITE_RESULTS = {
  SQLITE_ERROR: 1,
  SQLITE_PERM: 3,
  SQLITE_BUSY: 5,
  SQLITE_BUSY_RECOVERY: 5 | (1 << 8),
  SQLITE_READONLY: 8,
  SQLITE_READONLY_DBMOVED: 8 | (4 << 8),
  SQLITE_IOERR: 10,
  SQLITE_IOERR_VNODE: 10 | (27 << 8),
  SQLITE_CORRUPT: 11,
  SQLITE_FULL: 13,
  SQLITE_CANTOPEN: 14,
  SQLITE_AUTH: 23,
  SQLITE_NOTADB: 26,
} as const;

export type SqliteCode = keyof typeof SQLITE_RESULTS;

/** An error as SQLite raises it: its name, its number and its code. */
export function sqliteError(code: SqliteCode): Error {
  return Object.assign(new Error("failed"), {
    name: "SQLiteError",
    code,
    errno: SQLITE_RESULTS[code],
  });
}
