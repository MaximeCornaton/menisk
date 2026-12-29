import { type ModedMachine, machineOf, readHardware, readSensed } from "../adapters/machine.ts";
import { NoAnswer } from "../adapters/no-answer.ts";
import {
  membersOf,
  memoryBelow,
  memoryOfMembers,
  processes,
  rootOf,
} from "../adapters/processes.ts";
import type {
  FinishedStep,
  QueueReading,
  QueueStore,
  StoredJob,
  StoredRunningJob,
} from "../adapters/queue-store.ts";
import type { Act } from "../domain/acts.ts";
import { lasted, type Reading, type Stamp } from "../domain/awake.ts";
import { placesEnded, type Stranded, stillPlaced } from "../domain/end-of-place.ts";
import { type Capacity, type Hardware, limitsOf } from "../domain/machine.ts";
import { type JobMemory, tells, together } from "../domain/memory.ts";
import { type AgedFull, aged } from "../domain/mode.ts";
import type { Process } from "../domain/processes.ts";
import {
  inLane,
  LANES,
  type Lane,
  type Pressure,
  placesIn,
  type Refused,
  serve,
} from "../domain/queue.ts";
import type { StopState } from "../domain/stop-record.ts";
import { HOUR } from "../domain/units.ts";
import { freePlaces, placesSeen } from "./end-places.ts";
import { type Judged, lookThenAct } from "./look-then-act.ts";
import { jobsOf, lookAtQueue } from "./queue-look.ts";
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

/** What processes hold now, as `status` tells it. */
export interface Used {
  /** GB of those the system tells of; null when it tells of none. */
  used: number | null;
  /** Whether `used` is all of it: else it is a minimum. */
  usedComplete: boolean;
}

const NOTHING_TOLD: Used = { used: null, usedComplete: false };

export interface RunningJobStatus extends JobStatus, Used {
  /** Epoch milliseconds of its start. */
  startedAt: number;
  /** Milliseconds since it started (`lasted`). */
  ran: number;
}

export interface LaneStatus {
  lane: Lane;
  running: RunningJobStatus[];
  waiting: WaitingJobStatus[];
}

export interface QueueStatus {
  capacity: Capacity;
  pressure: Pressure;
  /** `full` when it is the mode, absent in balanced. */
  mode?: AgedFull | undefined;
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

/** The rows of one look at the queue with their stops, those whose place has ended included. */
export type QueueRows = Pick<QueueJobs, "waiting" | "running"> & {
  stops: ReadonlyMap<number, StopState>;
};

/** A view with what it read of the queue for who asks which processes are its own. */
export interface ReadView extends QueueView {
  rows: QueueRows;
  /** The memory of all the running jobs it shows. */
  held: JobMemory;
}

/** A running job as the screen shows it: one that lives, whether admission counts it or not. */
export interface SeenRunning extends RunningJobStatus {
  lane: Lane;
  /** False when its place is free (its stop is over) but something of it lives: it is shown, not counted. */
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
export const STEPS = { within: HOUR, most: 30 };

/** After a sweep: the places that ended are freed and the jobs nobody watches taken one step further, as `menisk run` does. */
export function settledView(store: QueueStore, act: Act): ReadView {
  const hardware = readHardware();
  const read = () => readSensed(hardware);
  const { state, machine, rows } = lookThenAct(act, store, read, {
    take: () => undefined,
    judge: ({ look, alive }) => placesEnded(jobsOf(look.state), alive, look.now),
    changes: (ended) => ended.size > 0,
    act(judged) {
      const found = judged();
      freePlaces(store, found.verdict);
      return withoutEnded(found);
    },
    leave: withoutEnded,
  });
  const view = viewOf(state, machine, hardware, measuredBy());
  return { ...view, rows, held: heldBy(view.status.lanes.flatMap((lane) => lane.running)) };
}

/** What a judged look shows of the queue: the jobs whose place has not ended, and the machine that judged. */
function withoutEnded({ look, verdict: ended, machine }: Judged<undefined, Set<number>>) {
  const waiting = stillPlaced(look.state.waiting, ended);
  const running = stillPlaced(look.state.running, ended);
  const state = { ...look.state, waiting, running, now: look.now };
  return { state, machine, rows: { ...look.state, stops: look.stops } };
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
): SeenView & ReadView {
  const hardware = readHardware();
  const sensed = readSensed(hardware);
  const state = blocking(act, (attempt) =>
    reading.readAct(attempt, () => {
      const { now, state: all, stops, choice } = lookAtQueue(reading, limitsOf(hardware));
      const { ended, alive, stranded } = placesSeen(jobsOf(all), stops, members, now);
      return {
        now,
        choice,
        ...all,
        waiting: stillPlaced(all.waiting, ended),
        running: stillPlaced(all.running, ended),
        uncounted: all.running.filter((job) => ended.has(job.id) && alive.has(job.id)),
        stranded,
        rows: { waiting: all.waiting, running: all.running, stops },
        finished: reading.finishedSteps(now.wall - STEPS.within, STEPS.most),
      };
    }),
  );
  const { now, finished, stranded, rows } = state;
  const machine = machineOf(sensed, state.choice);
  // What each job holds is read once, for the lanes and for the list of what lives.
  const measure = measuredBy();
  const held = new Map([...state.running, ...state.uncounted].map((job) => [job.id, measure(job)]));
  const used = (job: StoredRunningJob) => held.get(job.id) ?? NOTHING_TOLD;
  const shown = (counted: boolean) => (job: QueueJobs["running"][number]) => ({
    ...runningOf(job, now, used(job)),
    lane: job.lane,
    counted,
    stranded: stranded.get(job.id) ?? null,
  });
  const running = [...state.running.map(shown(true)), ...state.uncounted.map(shown(false))];
  return {
    ...viewOf(state, machine, hardware, used),
    now,
    running,
    finished,
    rows,
    held: heldBy(running),
  };
}

/**
 * The facts of the queue put in the order it serves them, with the reasons of the jobs that hold a lane. `used` says
 * what a running job holds now: the one thing that is read from the system, so the rest is pure and a test gives it
 * the same state as a machine would.
 */
export function viewOf(
  state: QueueJobs & { now: Reading },
  { capacity, pressure, mode }: ModedMachine,
  hardware: Hardware,
  used: (job: StoredRunningJob) => Used,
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
  const status = { capacity, pressure, ...(mode ? { mode: aged(mode, now.wall) } : {}), lanes };
  return { hardware, status, heads };
}

/** A running job at `now`, with what it holds. */
function runningOf(job: StoredRunningJob, now: Reading, used: Used): RunningJobStatus {
  return {
    ...statusOf(job, { wall: job.startedAt, awake: job.startedAwake }, job.cost),
    startedAt: job.startedAt,
    ran: lasted({ wall: job.startedAt, awake: job.startedAwake }, now),
    ...used,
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
function measuredBy(): (job: StoredRunningJob) => Used {
  const all = processes();
  return (job) => usedBy(job, all);
}

/** What all of a job needs now: what its container holds, else the tree below its command. */
function usedBy(job: StoredRunningJob, all: Process[]): Used {
  try {
    if (job.container) return usedOf(memoryOfMembers(job.container, job));
    return usedOf(memoryBelow(all, job.command ? rootOf(job.command) : []));
  } catch (error) {
    if (!(error instanceof NoAnswer)) throw error;
    return NOTHING_TOLD;
  }
}

const usedOf = (memory: JobMemory): Used =>
  tells(memory) ? { used: memory.gb, usedComplete: memory.complete } : NOTHING_TOLD;

/** The memory of all that these jobs hold: incomplete where one of them is not told in full. */
const heldBy = (jobs: readonly Used[]): JobMemory =>
  together(jobs.map(({ used, usedComplete }) => ({ gb: used ?? 0, complete: usedComplete })));

/** The memory a `Used` tells; undefined when it tells none. */
export const toldOf = ({ used, usedComplete }: Used): JobMemory | undefined =>
  used === null ? undefined : { gb: used, complete: usedComplete };

/** The memory of those that have a figure. */
export const usedTogether = (those: readonly Used[]): JobMemory =>
  together(those.flatMap((one) => toldOf(one) ?? []));

/**
 * How the memory that jobs may take is shared, for the bar of the screen: by what `serve` counts, the memory each
 * job is expected to need. What a job uses now is a second fact, never what is free.
 */
export interface MemoryShares {
  /** One for each large job that runs. `used`: what its processes hold now, null when not told. */
  jobs: ({ class: string; line: string; expected: number } & Used)[];
  /** What the large jobs may still take: their budget less what they are expected to need. */
  free: number;
  /** `used` is null when no small job runs, or when one of them has no figure. */
  small: { expected: number; limit: number } & Used;
}

/** GB that running jobs have reserved: what each is expected to need, the figure `serve` counts them at. */
export const reservedBy = (running: readonly RunningJobStatus[]): number =>
  running.reduce((sum, job) => sum + job.estimate, 0);

export function memoryShares({ capacity, lanes }: QueueStatus): MemoryShares {
  const running = (lane: Lane) => lanes.find((one) => one.lane === lane)?.running ?? [];
  const large = running("large").map((job) => ({
    class: job.class,
    line: job.line,
    expected: job.estimate,
    used: job.used,
    usedComplete: job.usedComplete,
  }));
  const small = running("small");
  const all = small.length > 0 && small.every((job) => job.used !== null);
  return {
    jobs: large,
    free: Math.max(0, capacity.large.memory - reservedBy(running("large"))),
    small: {
      expected: reservedBy(small),
      ...(all ? usedOf(usedTogether(small)) : NOTHING_TOLD),
      limit: capacity.small.memory,
    },
  };
}
