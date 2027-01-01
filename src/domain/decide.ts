import type { Stamp } from "./awake.ts";
import {
  type Alive,
  canStillAnswer,
  placesEnded,
  stillPlaced,
  type TimedJob,
} from "./end-of-place.ts";
import { present } from "./present.ts";
import {
  type Behind,
  isTurnOfSession,
  type Machine,
  placesIn,
  type Refused,
  type RunningJob,
  type Served,
  type Standing,
  serve,
  TURN_KEPT,
  type WaitingJob,
} from "./queue.ts";
import { type HeldRefusal, type RefusalKey, type Refusals, refusalChanges } from "./refusal.ts";

/** A job of the queue, as a decision looks at it. */
interface Queued extends TimedJob {
  id: number;
  pid: number;
  commandId: string;
  /** What a pass of the job would prove, null when a pass is not kept. */
  content: string | null;
}

/**
 * Who asks: a job that waits, named by its row, or one that arrives (no row of it waits). `vacantFor` is what the
 * waiting one has seen: the milliseconds for which it was told to wait while nothing ran, 0 when it was not
 * (`vacantSince`). `content` is the check it shares with others, null for a job that shares with none; `passed` says
 * that its pass is kept.
 */
export type Asker =
  | { kind: "waiting"; id: number; vacantFor: number }
  | { kind: "arriving"; parent: Parent; content: string | null; passed: boolean };

/** The job that started the one that arrives, as far as it is named: its row, and whether its `menisk run` lives. */
interface Parent {
  id: number | undefined;
  runs: boolean;
}

/** What a decision reads of the queue, and nothing else: all of it of one moment. */
export interface Snapshot {
  asker: Asker;
  waiting: readonly (Queued & WaitingJob)[];
  running: readonly (Queued & RunningJob)[];
  /** The dates of the sessions that wait which are not written yet (`dateSessions`). */
  due: readonly Served[];
  refusals: Refusals;
  /** By id, what lives of each job. */
  alive: ReadonlyMap<number, Alive>;
}

/** Where a job stands, a job behind naming the owed one by its place in the queue, which is what a person reads. */
export type Station = Refused | BehindAt;

/** A job behind, with the place of the owed job in place of its id. */
type BehindAt = Omit<Behind, "owed"> & { place: number };

/** Where a job that waits stands: what the person or the agent that asked is told. */
export interface Place {
  /** From 1, in the order the queue serves. */
  place: number;
  /** Jobs waiting. */
  of: number;
  /** GB it needs. */
  cost: number;
  /** Where it stands: refused for its own reason, or behind a job it would take the room of. */
  station: Station;
}

/** A job that starts now: its row is marked. */
interface Start {
  id: number;
  cost: number;
  session: number;
}

/** Everything the act writes: nothing in here means that the queue is left as it is. */
export interface Changes {
  /** The places that have ended. */
  ended: number[];
  refusals: { kept: HeldRefusal[]; ended: RefusalKey[] };
  start: Start | undefined;
  /** The dates sessions are now counted from, one for each session (`datesToWrite`). */
  served: Served[];
  /** The arriving job takes a row, and asks again once it has it. */
  enters: boolean;
}

/** What the asker is told. */
type Told =
  | { outcome: "passed" }
  | { outcome: "inside" }
  | { outcome: "follows"; pid: number }
  | { outcome: "enters" }
  | { outcome: "started"; start: Start }
  /** `vacant` says that nothing runs: whose turn it is has not come to take it. */
  | { outcome: "queued"; place: Place; vacant: boolean };

/**
 * Since when an asker has been told to wait while nothing ran, after what it was just told: what it keeps between two
 * asks, in its own memory and nowhere else. Undefined once anything runs, or once it is told something else.
 */
export function vacantSince<At extends Stamp>(
  before: At | undefined,
  told: Told,
  now: At,
): At | undefined {
  return told.outcome === "queued" && told.vacant ? (before ?? now) : undefined;
}

export interface Verdict {
  changes: Changes;
  told: Told;
}

/** No ended refusal is looked at: one ends only in a poll that also starts a job or keeps a refusal (`refusalChanges`). */
export function changesNothing({ ended, refusals, start, served, enters }: Changes): boolean {
  return (
    ended.length === 0 &&
    refusals.kept.length === 0 &&
    start === undefined &&
    served.length === 0 &&
    !enters
  );
}

/**
 * What one poll changes of the queue, and what it says. The one decision of a poll: the look asks for the act when the
 * changes are not empty, and the act runs it again on what it reads and applies them. Places that have ended are not
 * counted; the one that asks is never one of them, since it lives.
 *
 * A turn that nobody takes is lost. Beside nothing the first of the order always starts, so a job that waits while
 * nothing runs waits for another to come: one of an older menisk that orders otherwise, a stopped one, a stuck one.
 * Once the asker has seen that for `TURN_KEPT`, it starts itself. It starts alone, which any job may whatever its
 * size and the pressure, and in the act, where what runs is read again: of two that have seen it, the second finds the
 * first running. Only an order is lost, never a place nor memory.
 */
export function decide(snapshot: Snapshot, machine: Machine, now: Stamp): Verdict {
  const { asker, alive } = snapshot;
  const ended = placesEnded([...snapshot.waiting, ...snapshot.running], alive, now);
  if (asker.kind === "waiting") ended.delete(asker.id);
  const waiting = stillPlaced(snapshot.waiting, ended);
  const running = stillPlaced(snapshot.running, ended);
  const unchanged = {
    ended: [...ended],
    refusals: { kept: [], ended: [] },
    start: undefined,
    served: [],
    enters: false,
  };

  if (asker.kind === "arriving") {
    const told = arrives(asker, waiting, running, alive);
    return { changes: { ...unchanged, enters: told.outcome === "enters" }, told };
  }

  const { starting, standings, dated } = serve(waiting, running, machine);
  const mine = present(
    waiting.find((job) => job.id === asker.id),
    "waiting job that asks",
  );
  const vacant = running.length === 0;
  const turn =
    vacant && asker.vacantFor >= TURN_KEPT ? mine : starting.find((job) => job.id === asker.id);
  // Before this job starts, in the same act: no job passes one whose refusal runs and is not written down.
  const refusals = refusalChanges({
    held: snapshot.refusals,
    waiting,
    dated,
    started: turn,
    now,
  });
  if (turn) {
    const { id, cost, session } = turn;
    const start = { id, cost, session };
    const taken = isTurnOfSession(turn, waiting) ? { session, at: now.wall } : undefined;
    return {
      changes: {
        ...unchanged,
        refusals,
        start,
        served: datesToWrite(snapshot.due, waiting, taken),
      },
      told: { outcome: "started", start },
    };
  }
  return {
    changes: { ...unchanged, refusals, served: datesToWrite(snapshot.due, waiting) },
    told: { outcome: "queued", place: placeOf(mine, waiting, standings), vacant },
  };
}

/**
 * The dates a poll writes, one for each session: those due of every session that waits, not of the asker
 * alone, and `taken`, the turn that a start takes, in place of the one its session was due.
 */
function datesToWrite(
  due: readonly Served[],
  waiting: readonly WaitingJob[],
  taken?: Served,
): Served[] {
  const waits = new Set(waiting.map(({ session }) => session));
  const dates = new Map(
    due.filter(({ session }) => waits.has(session)).map((one) => [one.session, one]),
  );
  if (taken) dates.set(taken.session, taken);
  return [...dates.values()];
}

/**
 * The same check on the same content runs once: a pass is read, a run that can still give one is waited for. A job
 * inside a job waits for nothing, since its parent holds its place until it ends.
 */
function arrives(
  { parent, content, passed }: Extract<Asker, { kind: "arriving" }>,
  waiting: readonly Queued[],
  running: readonly Queued[],
  alive: Snapshot["alive"],
): Told {
  if (passed) return { outcome: "passed" };
  // Its `menisk run` lives, or its row still holds a place once the sweep has judged it: also a row whose stop left
  // something, which the stop holds until its end, with what that starts.
  if (parent.runs || running.some((job) => job.id === parent.id)) return { outcome: "inside" };
  const answers = (job: Queued) =>
    job.content === content && canStillAnswer(present(alive.get(job.id), "facts of a job"));
  const same = content === null ? undefined : [...running, ...waiting].find(answers);
  return same ? { outcome: "follows", pid: same.pid } : { outcome: "enters" };
}

/** The place of a job that does not start, with the job it is behind named by its place. */
function placeOf(
  mine: WaitingJob,
  waiting: readonly WaitingJob[],
  standings: ReadonlyMap<number, Standing>,
): Place {
  const places = new Map(placesIn(waiting).map(({ job, place }) => [job.id, place]));
  const at = (id: number) => present(places.get(id), "place of a waiting job");
  const standing = present(standings.get(mine.id), "standing of a job that does not start");
  const station: Station =
    standing.kind === "refused"
      ? standing
      : { kind: "behind", ahead: standing.ahead, place: at(standing.owed) };
  return { place: at(mine.id), of: places.size, cost: mine.cost, station };
}
