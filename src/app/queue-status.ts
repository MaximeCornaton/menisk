import { readHardware, readMachine } from "../adapters/machine.ts";
import { NoAnswer } from "../adapters/no-answer.ts";
import { membersOf, memoryOf, memoryOfMembers, processes, rootOf } from "../adapters/processes.ts";
import type {
  FinishedStep,
  QueueReading,
  QueueStore,
  StoredJob,
  StoredRunningJob,
} from "../adapters/queue-store.ts";
import type { Act } from "../domain/acts.ts";
import { lasted, type Reading, type Stamp } from "../domain/awake.ts";
import { placesEnded, type Stranded } from "../domain/end-of-place.ts";
import type { Capacity, Hardware } from "../domain/machine.ts";
import type { Process } from "../domain/processes.ts";
import {
  inLane,
  LANES,
  type Lane,
  type Machine,
  type Pressure,
  placesIn,
  type Refused,
  serve,
} from "../domain/queue.ts";
import { MINUTE } from "../domain/rule.ts";
import { aliveOf, followed, freePlaces, placesSeen, sweep } from "./end-places.ts";
import { jobsOf, lookAtQueue, without } from "./queue-look.ts";
import type { QueueJobs } from "./queue-state.ts";
import { blocking } from "./while-busy.ts";

export interface JobStatus {
  pid: number;
  session: number;
  class: string;
  line: string;
  folder: string;
  priority: boolean;
  /** Epoch milliseconds of its arrival: an instant, which orders the activity of a session. */
  queuedAt: number;
  /** Milliseconds spent in the queue (`lasted`). */
  waited: number;
  /** GB it is expected to need. */
  estimate: number;
}

/** A job that waits, at its place in its lane (`placesIn`). */
export interface WaitingJobStatus extends JobStatus {
  place: number;
}

export interface RunningJobStatus extends JobStatus {
  /** Epoch milliseconds of its start. */
  startedAt: number;
  /** Milliseconds since it started (`lasted`). */
  ran: number;
  /** GB its whole process tree uses now; null when the system does not tell. */
  used: number | null;
}

export interface LaneStatus {
  lane: Lane;
  running: RunningJobStatus[];
  waiting: WaitingJobStatus[];
}

export interface QueueStatus {
  capacity: Capacity;
  pressure: Pressure;
  lanes: LaneStatus[];
}

/** What `status` shows, and by pid the waiting jobs whose own reason it says. */
export interface QueueView {
  /** What the machine is made of. */
  hardware: Hardware;
  status: QueueStatus;
  /** The first job `serve` refuses in each lane, and the one that closes it. */
  heads: ReadonlyMap<number, Refused>;
}

/** A running job as the screen shows it: one that lives, whether admission counts it or not. */
export interface SeenRunning extends RunningJobStatus {
  lane: Lane;
  /** False when its place is free (it outlived its limit and the last wait) but something of it lives: it is shown, not counted. */
  counted: boolean;
  /** Why nobody watches it; the next sweep stops it, or asks again for what it could not read. */
  stranded: Stranded | null;
}

/**
 * What a screen that refreshes reads in one transaction, so that every part of it is true at the same `now`.
 * `status` is what admission counts (the lanes, the reasons, the bar); `running` is what lives.
 */
export interface SeenView extends QueueView {
  /** The one reading of this view: the instants are read on its wall part, the durations through `lasted`. */
  now: Reading;
  running: SeenRunning[];
  /** By session, what its jobs ended since `STEPS.within`, newest first. */
  finished: ReadonlyMap<number, readonly FinishedStep[]>;
}

/** How far back a finished job is still a step of a session, and how many of each session are read. */
export const STEPS = { within: 60 * MINUTE, most: 30 };

/** After a sweep: the places that ended are freed and what a `menisk run` left behind is stopped, as `menisk run` does. */
export async function settledView(store: QueueStore, act: Act): Promise<QueueView> {
  const hardware = readHardware();
  const { capacity } = readMachine(hardware);
  const looked = blocking(act, (attempt) =>
    store.readAct(attempt, () => lookAtQueue(store, capacity)),
  );
  const { jobs, held } = await sweep(store, act, jobsOf(looked.state), looked.stops);
  const ended = placesEnded(jobsOf(looked.state), aliveOf(jobs, held), looked.now);
  // Nothing to free is nothing written: the look is then what is shown.
  const settled =
    ended.size === 0
      ? looked
      : blocking(act, (attempt) =>
          store.writeAct(attempt, () => {
            const inside = lookAtQueue(store, capacity);
            const living = jobsOf(inside.state);
            const gone = placesEnded(
              living,
              aliveOf(followed(living, inside.stops), held),
              inside.now,
            );
            freePlaces(store, gone);
            return { ...inside, state: without(inside.state, gone) };
          }),
        );
  const state = { ...settled.state, now: settled.now };
  return viewOf(state, readMachine(hardware), hardware, measuredBy());
}

/**
 * The same facts for a screen that refreshes all the time: it decides nothing and writes nothing. It stops
 * and frees no place. It shows every job of which something lives and counts, for the lanes, the reasons and
 * the bar, what admission counts: a job whose place is free but whose command or container lives is shown, not
 * counted, until a sweep ends it (the containers nobody watches are read for that). One transaction and one clock
 * for all of it.
 */
export function seenView(
  reading: QueueReading,
  act: Act,
  members: typeof membersOf = membersOf,
): SeenView {
  const hardware = readHardware();
  const machine = readMachine(hardware);
  const state = blocking(act, (attempt) =>
    reading.readAct(attempt, () => {
      const { now, state: all, stops } = lookAtQueue(reading, machine.capacity);
      const { ended, alive, stranded } = placesSeen(jobsOf(all), stops, members, now);
      return {
        now,
        ...without(all, ended),
        uncounted: all.running.filter((job) => ended.has(job.id) && alive.has(job.id)),
        stranded,
        finished: reading.finishedSteps(now.wall - STEPS.within, STEPS.most),
      };
    }),
  );
  const { now, finished, stranded } = state;
  // What each job holds is read once, for the lanes and for the list of what lives.
  const measure = measuredBy();
  const held = new Map([...state.running, ...state.uncounted].map((job) => [job.id, measure(job)]));
  const used = (job: StoredRunningJob) => held.get(job.id) ?? null;
  const shown = (counted: boolean) => (job: QueueJobs["running"][number]) => ({
    ...runningOf(job, now, used(job)),
    lane: job.lane,
    counted,
    stranded: stranded.get(job.id) ?? null,
  });
  return {
    ...viewOf(state, machine, hardware, used),
    now,
    running: [...state.running.map(shown(true)), ...state.uncounted.map(shown(false))],
    finished,
  };
}

/**
 * The facts of the queue put in the order it serves them, with the reasons of the jobs that hold a lane. `used` says
 * what a running job holds now: the one thing that is read from the system, so the rest is pure and a test gives it
 * the same state as a machine would.
 */
export function viewOf(
  state: QueueJobs & { now: Reading },
  { capacity, pressure }: Machine,
  hardware: Hardware,
  used: (job: StoredRunningJob) => number | null,
): QueueView {
  const { waiting, running, now } = state;
  const lanes = LANES.map((lane) => ({
    lane,
    running: inLane(running, lane).map((job) => runningOf(job, now, used(job))),
    waiting: placesIn(waiting, lane).map(({ job, place }) => ({
      ...statusOf(job, now, job.cost),
      place,
    })),
  }));
  const service = serve(waiting, running, { capacity, pressure });
  const said = new Set(service.heads.map(({ id }) => id));
  for (const standing of service.standings.values()) {
    if (standing.kind === "behind") said.add(standing.head);
  }
  const heads = new Map(
    waiting.flatMap((job) => {
      const standing = service.standings.get(job.id);
      return said.has(job.id) && standing?.kind === "refused" ? [[job.pid, standing] as const] : [];
    }),
  );
  return { hardware, status: { capacity, pressure, lanes }, heads };
}

/** A running job at `now`, with what it holds. */
function runningOf(job: StoredRunningJob, now: Reading, used: number | null): RunningJobStatus {
  return {
    ...statusOf(job, { wall: job.startedAt, awake: job.startedAwake }, job.cost),
    startedAt: job.startedAt,
    ran: lasted({ wall: job.startedAt, awake: job.startedAwake }, now),
    used,
  };
}

/** `waitedUntil` is the stamp of the end of its wait: its start, or now for a job that still waits. */
function statusOf(job: StoredJob, waitedUntil: Stamp, cost: number): JobStatus {
  return {
    pid: job.pid,
    session: job.session,
    class: job.class,
    line: job.line,
    folder: job.folder,
    priority: job.priority,
    queuedAt: job.queuedAt,
    waited: lasted({ wall: job.queuedAt, awake: job.queuedAwake }, waitedUntil),
    estimate: cost,
  };
}

/** What the jobs hold now, as the system says it: the processes are listed once for all of them. */
function measuredBy(): (job: StoredRunningJob) => number | null {
  const all = processes();
  return (job) => usedBy(job, all);
}

/** What all of a job needs now: what its container holds, else the tree below its command. */
function usedBy(job: StoredRunningJob, all: Process[]): number | null {
  if (job.container) {
    try {
      return memoryOfMembers(job.container, job);
    } catch (error) {
      if (!(error instanceof NoAnswer)) throw error;
      return null;
    }
  }
  return job.command ? memoryOf(all, rootOf(job.command)) : 0;
}

/**
 * How the memory that jobs may take is shared, for the bar of the screen: by what `serve` counts, the memory each
 * job is expected to need. What a job uses now is a second fact, never what is free.
 */
export interface MemoryShares {
  /** One for each large job that runs. `used`: what its processes hold now, null when not told. */
  jobs: { label: string; expected: number; used: number | null }[];
  /** What the large jobs may still take: their budget less what they are expected to need. */
  free: number;
  /** `used` is null when no small job runs, or when the system does not tell for one of them. */
  small: { expected: number; used: number | null; limit: number };
}

export function memoryShares({ capacity, lanes }: QueueStatus): MemoryShares {
  const running = (lane: Lane) => lanes.find((one) => one.lane === lane)?.running ?? [];
  const large = running("large").map((job) => ({
    label: job.class,
    expected: job.estimate,
    used: job.used,
  }));
  const small = running("small");
  const known = small.flatMap((job) => (typeof job.used === "number" ? [job.used] : []));
  return {
    jobs: large,
    free: Math.max(0, capacity.large.memory - large.reduce((sum, job) => sum + job.expected, 0)),
    small: {
      expected: small.reduce((sum, job) => sum + job.estimate, 0),
      used:
        small.length > 0 && known.length === small.length
          ? known.reduce((sum, one) => sum + one, 0)
          : null,
      limit: capacity.small.memory,
    },
  };
}
