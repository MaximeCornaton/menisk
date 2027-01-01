import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { clock } from "../../src/adapters/clock.ts";
import { identityOf, membersOf } from "../../src/adapters/processes.ts";
import { settleRun } from "../../src/app/end-run.ts";
import { poll } from "../../src/app/poll.ts";
import { settledView } from "../../src/app/queue-status.ts";
import { PATIENCE } from "../../src/domain/end-of-place.ts";
import { type ProcessIdentity, Roster } from "../../src/domain/processes.ts";
import type { NewJob } from "../../src/domain/stored-queue.ts";
import { MINUTE } from "../../src/domain/units.ts";
import { forcesOf, leftAfter } from "../cli/machine.ts";
import { readyScript } from "../ready-script.ts";
import {
  arrivalOf,
  type CountingStore,
  countingStore,
  endRuns,
  GONE_RUN,
  HEAVY,
  inAct,
  NO_STRAIN,
  newJob,
  readingAgo,
  SENSED,
  simulatedProcess,
  storedJobs,
  taskNamed,
  testActs,
} from "../support.ts";

/** The limit of the jobs here. */
const LIMIT_MINUTES = 1;
const LIMIT = LIMIT_MINUTES * MINUTE;
/**
 * Past the limit and not yet past the last wait after it: what still lives holds its place, so that only its stop
 * frees it.
 */
const PAST_LIMIT = LIMIT + PATIENCE.lastWait / 6;
/** Past the grace of a TERM, so that the step that is due is the KILL. */
const TERM_AGO = PATIENCE.grace + 1000;

let folder: string;
let path: string;
let store: CountingStore;
let others: CountingStore[] = [];
/** What `commandOf` started: each with the process that leads its session, once it has said it is ready. */
let commands: { child: Bun.Subprocess<"ignore", "pipe">; leader?: ProcessIdentity }[] = [];
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "menisk-"));
  path = join(folder, "queue.db");
  store = countingStore(path, simulatedProcess());
});
afterEach(async () => {
  await endRuns();
  for (const one of [store, ...others]) one.close();
  others = [];
  for (const { child } of commands) {
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      // Gone already.
    }
    await child.exited;
  }
  commands = [];
  rmSync(folder, { recursive: true });
});

/** Once nothing is left of the session of any command: a member can outlive its leader for a moment. */
const allEnded = async () => {
  const leaders = commands.flatMap(({ leader }) => leader ?? []);
  expect(await leftAfter(forcesOf(leaders))).toEqual([]);
};

/** A command in a session of its own that says when it is ready. */
async function commandOf(script: string): Promise<ProcessIdentity> {
  const child = Bun.spawn(["/bin/sh", "-c", script], { detached: true });
  const command: (typeof commands)[number] = { child };
  commands.push(command);
  await child.stdout.getReader().read();
  const identity = identityOf(child.pid);
  if (!identity) throw new Error("the command is gone before it was read");
  command.leader = identity;
  return identity;
}

/** A heavy job that has just started, whose `menisk run` is gone, and what it left running. */
function left(hold: (id: number) => void): number {
  return inAct(store, () => {
    const id = store.jobs.add(newJob({ ...GONE_RUN, defaultCost: HEAVY, timeout: LIMIT_MINUTES }));
    store.jobs.start(id, HEAVY, readingAgo(0));
    hold(id);
    return id;
  });
}

/** What was left, and how it comes to be stopped by the next sweep. */
interface Holder {
  id: number;
  expire(): void;
}

/** One left in a container, whose command leads its session. */
interface Abandoned extends Holder {
  command: ProcessIdentity;
}

/** A job whose container holds a command that ignores TERM, with no stop written. */
async function contained() {
  const command = await commandOf(
    readyScript({ setUp: "trap '' TERM; sleep 300 &", say: "echo ready", goesOn: "wait" }),
  );
  const id = left(() => {
    store.jobs.holdContainer({
      container: { kind: "session", id: command.pid, born: command.born },
      wrapper: GONE_RUN,
      command: GONE_RUN,
      startedAt: 1,
    });
  });
  return { id, command };
}

/**
 * One whose container holds a command that ignores TERM, asked `termAgo` before now: long enough ago to be forced
 * now, unless told otherwise. The leader of a session is not a member of it: the member is one child that stays, never one started again and again.
 */
async function abandoned(termAgo = TERM_AGO): Promise<Abandoned> {
  const { id, command } = await contained();
  const asked = () =>
    store.jobs.keepStop(GONE_RUN, { asked: readingAgo(termAgo), killDue: null, found: [] });
  return { id, command, expire: () => inAct(store, asked) };
}

/** What a look finds in the container of `contained`. */
function foundIn(command: ProcessIdentity): readonly ProcessIdentity[] {
  const roster = new Roster();
  membersOf({ kind: "session", id: command.pid, born: command.born }, GONE_RUN, roster);
  return roster.found();
}

/** A job whose `menisk run` is gone and whose command, with no container, goes on. */
async function uncontained() {
  const command = await commandOf("echo ready; exec sleep 300");
  const id = left(() => store.jobs.holdFor(GONE_RUN, command));
  return { id, command };
}

/** One whose command, with no container, outlives it. */
async function leftBehind(): Promise<Holder> {
  const { id } = await uncontained();
  const pastLimit = () => store.jobs.start(id, HEAVY, readingAgo(PAST_LIMIT));
  return { id, expire: () => inAct(store, pastLimit) };
}

/** The clock of the program, which a test moves forward. */
function movingClock() {
  const read = clock.now.bind(clock);
  let ahead = 0;
  const spy = spyOn(clock, "now").mockImplementation(() => {
    const { wall, awake, local } = read();
    return { wall: wall + ahead, awake: awake === null ? null : awake + ahead, local };
  });
  return {
    run: (ms: number) => {
      ahead += ms;
    },
    restore: () => spy.mockRestore(),
  };
}

/** A job that waits: the `menisk run` it is of. */
function waiting(): NewJob {
  const job = newJob({ defaultCost: HEAVY });
  inAct(store, () => store.jobs.add(job));
  return job;
}

/** One poll of the `menisk run` of a waiting job. */
async function pollOf(run: ProcessIdentity) {
  const arrival = await arrivalOf({ run });
  const asking = {
    store,
    arrival,
    key: null,
    read: () => SENSED,
    describe: () => "",
  };
  return testActs().run("runPoll", (act) => poll(act, asking));
}

const view = () => testActs().run("status", (act) => settledView(store, act));
const shown = async () => {
  const { running, waiting } = (await view()).status;
  return [...running, ...waiting];
};
const ids = () => inAct(store, () => storedJobs(store)).map(({ id }) => id);

test.each([
  ["a container that is killed", () => abandoned()],
  ["a command left behind that is stopped", leftBehind],
])("the place of %s is given once nothing of it is left", async (_, leave) => {
  const holder = await leave();
  const job = waiting();
  // It already knows why it waits: this poll has nothing to write, so only the stop makes the next one act.
  expect(await pollOf(job)).toMatchObject({ outcome: "queued" });
  holder.expire();
  // The poll that signals gives nothing back: what it signalled may still live, with its memory.
  expect(await pollOf(job)).toMatchObject({ outcome: "queued" });
  await allEnded();
  expect(await pollOf(job)).toMatchObject({ outcome: "started" });
});

test.each([
  ["a container that is killed", () => abandoned()],
  ["a command left behind that is stopped", leftBehind],
])("status lists %s until nothing of it is left", async (_, leave) => {
  (await leave()).expire();
  expect(await shown()).toHaveLength(1);
  await allEnded();
  expect(await shown()).toEqual([]);
});

test("status with no place to free takes no write act", async () => {
  inAct(store, () => store.jobs.add(newJob()));
  store.writes = 0;
  expect(await shown()).toHaveLength(1);
  expect(store.writes).toBe(0);
});

test("status frees the places its act finds ended, and shows none of them", async () => {
  const gone = () => newJob({ ...GONE_RUN });
  const seen = inAct(store, () => store.jobs.add(gone()));
  const other = countingStore(path, simulatedProcess());
  others.push(other);
  let later: number | undefined;
  // Another job is found gone only by the act: the look that asked for it did not know it.
  store.beforeWrite = () => {
    later = inAct(other, () => other.jobs.add(gone()));
  };
  expect(await shown()).toEqual([]);
  store.beforeWrite = undefined;
  expect(later).toBeDefined();
  expect(ids()).not.toContain(seen);
  expect(ids()).toEqual([]);
});

test("a step another sweeper took between the look and the write still makes the poll look again", async () => {
  const holder = await abandoned();
  const job = waiting();
  expect(await pollOf(job)).toMatchObject({ outcome: "queued" });
  holder.expire();
  const other = countingStore(path, simulatedProcess());
  others.push(other);
  // It found what this poll finds, so that the step alone is news to the look.
  const found = foundIn(holder.command);
  expect(found).not.toEqual([]);
  // The first write act of this poll is that of its KILL.
  store.beforeWrite = () => {
    store.beforeWrite = undefined;
    const now = clock.now();
    inAct(other, () => other.jobs.keepStop(GONE_RUN, { asked: now, killDue: now, found }));
  };
  store.writes = 0;
  await pollOf(job);
  // The write of the sweep, then the act that looks again.
  expect(store.writes).toBe(2);
});

test("a place ended by another between the look and the write is given by that same poll", async () => {
  const holder = await abandoned();
  const job = waiting();
  expect(await pollOf(job)).toMatchObject({ outcome: "queued" });
  holder.expire();
  const other = countingStore(path, simulatedProcess());
  others.push(other);
  // The first write act of this poll is that of its KILL.
  store.beforeWrite = () => {
    store.beforeWrite = undefined;
    inAct(other, () => other.jobs.remove(holder.id));
  };
  expect(await pollOf(job)).toMatchObject({ outcome: "started" });
});

test("a step that is not yet due makes nobody act", async () => {
  (await abandoned(0)).expire();
  // The first look writes what it found.
  await shown();
  store.writes = 0;
  expect(await shown()).toHaveLength(1);
  expect(store.writes).toBe(0);
});

test.each([
  ["a container nobody watches", contained],
  ["a command left behind", uncontained],
])(
  "%s keeps its place when its last wait passes between the look and the write: it is stopped first",
  async (_, leave) => {
    const machine = movingClock();
    try {
      const { id, command } = await leave();
      // Neither left behind nor abandoned yet, so the sweep of this poll has nothing to do.
      inAct(store, () => store.jobs.start(id, HEAVY, readingAgo(LIMIT - PATIENCE.lastWait / 2)));
      store.beforeWrite = () => {
        store.beforeWrite = undefined;
        machine.run(2 * PATIENCE.lastWait);
      };
      const arrival = await arrivalOf();
      const asking = { store, arrival, key: null, read: () => SENSED };
      testActs().run("runPoll", (act) => poll(act, { ...asking, describe: () => "" }));
      expect(ids()).toContain(id);
      expect(identityOf(command.pid)).toEqual(command);
      await view();
      expect(inAct(store, () => store.jobs.stops().get(id))).toBeDefined();
    } finally {
      machine.restore();
    }
  },
);

test.each([
  [
    "was settled with something of it left",
    (command: ProcessIdentity) => {
      const now = clock.now();
      const result = {
        end: "too long" as const,
        peak: 1,
        peakedAt: undefined,
        processor: undefined,
        complete: true,
        strain: NO_STRAIN,
        left: { asked: now, killDue: now, found: [command] },
      };
      const settled = {
        run: GONE_RUN,
        task: taskNamed("task"),
        result,
        pass: { key: "k", proven: false },
      };
      testActs().run("runPoll", (act) => settleRun(store, act.attempt(), settled));
    },
  ],
  ["died with its command still running", () => {}],
])("the same check does not wait for a run that %s", async (_, end) => {
  const command = await commandOf("echo ready; exec sleep 300");
  inAct(store, () => {
    const id = store.jobs.add(newJob({ ...GONE_RUN, content: "k", timeout: LIMIT_MINUTES }));
    store.jobs.start(id, 1, readingAgo(0));
    store.jobs.holdFor(GONE_RUN, command);
  });
  end(command);
  const arrival = await arrivalOf({ content: "k" });
  const asking = { store, arrival, key: "k", read: () => SENSED };
  const got = testActs().run("runPoll", (act) => poll(act, { ...asking, describe: () => "" }));
  expect(got).toMatchObject({ outcome: "started" });
});
