import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { clock } from "../../src/adapters/clock.ts";
import { Unsupported } from "../../src/adapters/no-answer.ts";
import { identityOf } from "../../src/adapters/processes.ts";
import { poll } from "../../src/app/poll.ts";
import { settledView } from "../../src/app/queue-status.ts";
import { PATIENCE } from "../../src/domain/end-of-place.ts";
import type { ProcessIdentity } from "../../src/domain/processes.ts";
import { MINUTE } from "../../src/domain/rule.ts";
import {
  arrivalOf,
  CountingStore,
  GONE_RUN,
  HEAVY,
  inAct,
  MACHINE,
  newJob,
  readingAgo,
  simulatedProcess,
  storedJobs,
  testActs,
} from "../support.ts";

/** The limit of the jobs here. */
const LIMIT_MINUTES = 1;
/**
 * Past the limit and not yet past the last wait after it: what still lives holds its place, so that only its stop
 * frees it.
 */
const PAST_LIMIT = LIMIT_MINUTES * MINUTE + PATIENCE.lastWait / 6;
/** Past the last wait too: what nobody watches in a container is abandoned. */
const PAST_LAST_WAIT = LIMIT_MINUTES * MINUTE + 2 * PATIENCE.lastWait;
/** Past the grace of a TERM, so that the step that is due is the KILL. */
const TERM_AGO = PATIENCE.grace + 1000;

let folder: string;
let path: string;
let store: CountingStore;
let others: CountingStore[] = [];
let commands: Bun.Subprocess<"ignore", "pipe">[] = [];
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "menisk-"));
  path = join(folder, "queue.db");
  store = new CountingStore(path, simulatedProcess());
});
afterEach(async () => {
  for (const one of [store, ...others]) one.close();
  others = [];
  for (const command of commands) {
    try {
      process.kill(-command.pid, "SIGKILL");
    } catch {
      // Gone already.
    }
    await command.exited;
  }
  commands = [];
  rmSync(folder, { recursive: true });
});

/** A command in a session of its own that says when it is ready. */
async function commandOf(script: string): Promise<ProcessIdentity> {
  const command = Bun.spawn(["/bin/sh", "-c", script], { detached: true });
  commands.push(command);
  await command.stdout.getReader().read();
  const identity = identityOf(command.pid);
  if (!identity) throw new Error("the command is gone before it was read");
  return identity;
}

/** A heavy job that has just started, whose `menisk run` is gone, and what it left running. */
function left(hold: (id: number) => void): number {
  return inAct(store, () => {
    const id = store.add(newJob({ ...GONE_RUN, defaultCost: HEAVY, timeout: LIMIT_MINUTES }));
    store.start(id, HEAVY, readingAgo(0));
    hold(id);
    return id;
  });
}

/** What was left, and how long ago it must have started for a sweep to stop it. */
interface Holder {
  id: number;
  startedAgo: number;
}

/**
 * One whose container holds a command that ignores TERM, asked `termAgo` before now: long enough ago to be forced
 * now, unless told otherwise. The leader of a
 * session is not a member of it: the member is one child that stays, never one started again and again.
 */
async function abandoned(termAgo = TERM_AGO): Promise<Holder> {
  const command = await commandOf("trap '' TERM; sleep 300 & echo ready; wait");
  const id = left((id) => {
    store.holdContainer(id, {
      container: { kind: "session", id: command.pid, born: command.born },
      wrapper: GONE_RUN,
      command: GONE_RUN,
      startedAt: 1,
    });
    store.claimStop(id, readingAgo(termAgo), PATIENCE.grace);
  });
  return { id, startedAgo: PAST_LAST_WAIT };
}

/** One whose command, with no container, outlives it. */
async function leftBehind(): Promise<Holder> {
  const command = await commandOf("echo ready; exec sleep 300");
  return { id: left((id) => store.holdFor(id, command)), startedAgo: PAST_LIMIT };
}

/** Lets the time of a holder pass: its next sweep stops it. */
const expire = ({ id, startedAgo }: Holder) =>
  inAct(store, () => store.start(id, HEAVY, readingAgo(startedAgo)));

const waiting = () => inAct(store, () => store.add(newJob({ defaultCost: HEAVY })));

/** One poll of the waiting job `id`. */
async function pollOf(id: number) {
  const arrival = await arrivalOf();
  const asking = {
    store,
    arrival,
    id,
    key: null,
    read: () => MACHINE,
    describe: () => "",
  };
  return testActs().run("runPoll", (act) => poll(act, asking));
}

const view = () => testActs().run("status", (act) => settledView(store, act));
const shown = async () =>
  (await view()).status.lanes.flatMap((lane) => [...lane.running, ...lane.waiting]);
const ids = () => inAct(store, () => storedJobs(store)).map(({ id }) => id);

test.each([
  ["a container that is killed", () => abandoned()],
  ["a command left behind that is stopped", leftBehind],
])("the place of %s is given by the same poll", async (_, leave) => {
  const holder = await leave();
  const id = waiting();
  // It already knows why it waits: this poll has nothing to write, so only the stop makes the next one act.
  expect(await pollOf(id)).toMatchObject({ outcome: "queued" });
  expire(holder);
  expect(await pollOf(id)).toMatchObject({ outcome: "started" });
});

test.each([
  ["a container that is killed", () => abandoned()],
  ["a command left behind that is stopped", leftBehind],
])("status does not list %s", async (_, leave) => {
  expire(await leave());
  expect(await shown()).toEqual([]);
});

test("status with no place to free takes no write act", async () => {
  inAct(store, () => store.add(newJob()));
  store.writes = 0;
  expect(await shown()).toHaveLength(1);
  expect(store.writes).toBe(0);
});

test("status frees the places its act finds ended, and shows none of them", async () => {
  const gone = () => newJob({ ...GONE_RUN });
  const seen = inAct(store, () => store.add(gone()));
  const other = new CountingStore(path, simulatedProcess());
  others.push(other);
  let later: number | undefined;
  // Another job is found gone only by the act: the look that asked for it did not know it.
  store.beforeWrite = () => {
    later = inAct(other, () => other.add(gone()));
  };
  expect(await shown()).toEqual([]);
  store.beforeWrite = undefined;
  expect(later).toBeDefined();
  expect(ids()).not.toContain(seen);
  expect(ids()).toEqual([]);
});

test("a step another sweeper claimed between the look and the claim still makes the poll act", async () => {
  const holder = await abandoned();
  const id = waiting();
  expect(await pollOf(id)).toMatchObject({ outcome: "queued" });
  expire(holder);
  const other = new CountingStore(path, simulatedProcess());
  others.push(other);
  // The first write act of this poll is its claim of the KILL.
  store.beforeWrite = () => {
    store.beforeWrite = undefined;
    inAct(other, () => other.claimStop(holder.id, clock.now(), PATIENCE.grace));
  };
  expect(await pollOf(id)).toMatchObject({ outcome: "started" });
});

test("a step that is not yet due makes nobody act", async () => {
  expire(await abandoned(0));
  store.writes = 0;
  expect(await shown()).toHaveLength(1);
  expect(store.writes).toBe(0);
});

test("on a database that cannot be written status answers from its look, and a poll does not", async () => {
  const gone = inAct(store, () => store.add(newJob({ ...GONE_RUN })));
  const id = waiting();
  store.beforeWrite = () => {
    throw new Unsupported("the disk is full");
  };
  // The one that waits, and not the dead one.
  expect(await shown()).toHaveLength(1);
  await expect(pollOf(id)).rejects.toThrow(Unsupported);
  store.beforeWrite = undefined;
  expect(ids()).toEqual([gone, id]);
});
