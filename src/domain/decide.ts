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
  type Job,
  type Lane,
  type Machine,
  placesIn,
  type Refused,
  type Served,
  type Standing,
  serve,
  turnId,
  type WaitingJob,
} from "./queue.ts";
import { type HeldRefusal, type RefusalKey, type Refusals, refusalChanges } from "./refusal.ts";

/** A job of the queue, as a decision looks at it. */
export interface Queued extends TimedJob {
  id: number;
  pid: number;
  commandId: string;
  /** What a pass of the job would prove, null when a pass is not kept. */
  content: string | null;
}

/**
 * Who asks: a job that waits, named by its row, or one that arrives (no row of it waits). `content` is the check it
 * shares with others, null for a job that shares with none; `passed` says that its pass is kept.
 */
export type Asker =
  | { kind: "waiting"; id: number }
  | { kind: "arriving"; parent: Parent; content: string | null; passed: boolean };

/** The job that started the one that arrives, as far as it is named: its row, and whether its `menisk run` lives. */
export interface Parent {
  id: number | undefined;
  runs: boolean;
}

/** What a decision reads of the queue, and nothing else: all of it of one moment. */
export interface Snapshot {
  asker: Asker;
  waiting: readonly (Queued & WaitingJob)[];
  running: readonly (Queued & Job)[];
  /** The dates of the sessions that wait which are not written yet (`dateSessions`). */
  due: readonly Served[];
  refusals: Refusals;
  /** By id, what lives of each job. */
  alive: ReadonlyMap<number, Alive>;
}

/** Where a job stands in its lane, a job behind naming the head by its place in the lane, which is what a person reads. */
export type Station = Refused | BehindAt;

/** A job behind, with the place of its head in place of the head's id. */
type BehindAt = Omit<Behind, "head"> & { place: number };

/** Where a job that waits stands: what the person or the agent that asked is told. */
export interface Place {
  /** From 1, in the order its lane serves. */
  place: number;
  /** Jobs waiting in its lane. */
  of: number;
  lane: Lane;
  /** GB it needs. */
  cost: number;
  /** Where it stands in its lane: refused for its own reason, or behind the job that closes the lane. */
  station: Station;
}

/** A job that starts now: its row is marked. */
export interface Start {
  id: number;
  lane: Lane;
  cost: number;
  session: number;
}

/** Everything the act writes: nothing in here means that the queue is left as it is. */
export interface Changes {
  /** The places that have ended. */
  ended: number[];
  refusals: { kept: HeldRefusal[]; ended: RefusalKey[] };
  start: Start | undefined;
  /** The dates the lanes now count sessions from, one for each session of a lane (`datesToWrite`). */
  served: Served[];
  /** The arriving job takes a row, and asks again once it has it. */
  enters: boolean;
}

/** What the asker is told. */
export type Told =
  | { outcome: "passed" }
  | { outcome: "inside" }
  | { outcome: "follows"; pid: number }
  | { outcome: "enters" }
  | { outcome: "started"; start: Start }
  | { outcome: "queued"; place: Place };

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

  const { starting, standings, heads } = serve(waiting, running, machine);
  const mine = present(
    waiting.find((job) => job.id === asker.id),
    "waiting job that asks",
  );
  const turn = starting.find((job) => job.id === asker.id);
  // Before this job starts, in the same act: no job passes a head whose patience is not written down.
  const refusals = refusalChanges({
    held: snapshot.refusals,
    waiting,
    heads,
    started: turn,
    now,
  });
  if (turn) {
    const { id, lane, cost, session } = turn;
    const start = { id, lane, cost, session };
    const taken = isTurnOfSession(turn, waiting) ? { lane, session, at: now.wall } : undefined;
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
    told: { outcome: "queued", place: placeOf(mine, waiting, standings) },
  };
}

/**
 * The dates a poll writes, one for each session of a lane: those due of every session that waits, not of the asker
 * alone, and `taken`, the turn that a start takes, in place of the one its session was due.
 */
function datesToWrite(
  due: readonly Served[],
  waiting: readonly WaitingJob[],
  taken?: Served,
): Served[] {
  const waits = new Set(waiting.map(turnId));
  const dates = new Map(
    due.filter((one) => waits.has(turnId(one))).map((one) => [turnId(one), one]),
  );
  if (taken) dates.set(turnId(taken), taken);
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

/** The place of a job that does not start, with its head named by its place in the lane. */
function placeOf(
  mine: WaitingJob,
  waiting: readonly WaitingJob[],
  standings: ReadonlyMap<number, Standing>,
): Place {
  const places = new Map(placesIn(waiting, mine.lane).map(({ job, place }) => [job.id, place]));
  const at = (id: number) => present(places.get(id), "place of a waiting job");
  const standing = present(standings.get(mine.id), "standing of a job that does not start");
  const station: Station =
    standing.kind === "refused"
      ? standing
      : { kind: "behind", ahead: standing.ahead, place: at(standing.head) };
  return { place: at(mine.id), of: places.size, lane: mine.lane, cost: mine.cost, station };
}
