/**
 * The port of the queue that lies in a file: what the use cases read and write of it, one interface for each concern.
 * What only looks has its reads apart from the writes. A use case asks for the parts it needs. `adapters/queue/`
 * answers it.
 */
import type { Attempt } from "./acts.ts";
import type { Reading, Span } from "./awake.ts";
import type { Container } from "./container.ts";
import type { Past, Run } from "./estimate.ts";
import type { Finished, Outcome } from "./history.ts";
import type { Strain } from "./memory-watch.ts";
import type { Choice, Mode } from "./mode.ts";
import type { ProcessIdentity } from "./processes.ts";
import type { Lane, Pressure } from "./queue.ts";
import type { HeldRefusal, RefusalKey } from "./refusal.ts";
import type { Window } from "./retention.ts";
import type { StopState } from "./stop-record.ts";
import type { ShownLine, Task } from "./task.ts";

/** Its own identity is the one of the `menisk run` that waits for it. */
export interface JobFacts extends ProcessIdentity {
  session: number;
  class: string;
  /** Jobs of one task share their memory history. */
  task: Task;
  line: ShownLine;
  folder: string;
  /** What a pass of this job would prove, null when a pass is not kept. */
  content: string | null;
  priority: boolean;
  /** GB its rule says: what a row with no weight is read by. */
  defaultCost: number;
  /** Minutes of run time. */
  timeout: number;
  /** Epoch milliseconds of its arrival, and the awake reading of it. */
  queuedAt: number;
  /** Null where the awake clock could not be read. */
  queuedAwake: number | null;
}

/** A job as it enters the queue. */
export interface NewJob extends JobFacts {
  /**
   * GB, decided once by the process that owns the row, so that every process reads the same weight, an older menisk
   * included.
   */
  weight: number;
}

export interface StoredJob extends Omit<JobFacts, "task" | "line"> {
  /** What was kept: its text, as read back. */
  task: string;
  line: string;
  /** The hash of its task, for what is kept beyond the job: an older menisk writes its line with the secrets in it. */
  commandId: string;
  id: number;
  /** As `NewJob.weight`; null for a row an older menisk wrote with no `--cost`, which its rule weighs. */
  weight: number | null;
  /** Epoch milliseconds, null while it waits. */
  startedAt: number | null;
  /** Null while it waits, and where no awake clock was read (an older menisk, or a machine that cannot). */
  startedAwake: number | null;
  /** The command itself (behind its guard, in a container), null until it is started. */
  command: ProcessIdentity | null;
  /** What keeps its processes together, null for a job that has none: a terminal, or an older menisk. */
  container: Container | null;
}

export interface StoredRunningJob extends StoredJob {
  startedAt: number;
  cost: number;
}

/** What is kept of where the processes of one job are held. */
export interface HeldContainer {
  container: Container;
  /** The `menisk run` that watches it, whose death tells nothing of its command. */
  wrapper: ProcessIdentity;
  command: ProcessIdentity;
  startedAt: number;
}

/** What a finished job leaves. */
export interface Remembered extends Finished {
  task: Task;
  /** The coding agent process the job came from. */
  session: number;
  /** What its memory did; null for a command that did not run (`kept`). */
  strain: Strain | null;
  /**
   * Awake milliseconds from the start of the command to `MemoryWatch.peakedAt`; null when no look saw any memory, or
   * the awake clock was not read. A rule that uses the room measured cannot be judged without it.
   */
  peakedAwake: number | null;
  /** The pressure of the machine when it started; null for a command that did not run. */
  pressureAtStart: Pressure | null;
}

/** A job of a session that ended and was run (not one a pass answered), for a person who looks. */
export interface FinishedStep {
  class: string;
  outcome: Outcome;
  /** Run time, null when not known; `duration` tells the milliseconds. */
  ran: Span | null;
  /** Epoch milliseconds when it ended. */
  at: number;
}

/** The last time the latest version was asked for; `latest` is the last answer, null when there was none. */
export interface UpdateCheck {
  askedAt: number;
  latest: string | null;
}

export interface JobsReading {
  waiting(): StoredJob[];
  running(): StoredRunningJob[];
  /** The stops that are written down, by job. */
  stops(): Map<number, StopState>;
}

/**
 * The jobs, with what holds their processes and the stops under way. A job is read, and written by its run, only where
 * its processes can be judged (`judges`).
 */
export interface Jobs extends JobsReading {
  add(job: NewJob): number;
  /**
   * Removes the rows that nobody here judges and that are of another boot than `run`: the view they were written in
   * ended with it, so that nothing else would ever remove them.
   */
  forgetEndedBoots(run: ProcessIdentity): void;
  /**
   * Where the processes of a job are kept together, for as long as the job is: on the row of the `menisk run` that
   * watches it, when the queue has one.
   */
  holdContainer(held: HeldContainer): void;
  /** The rows of jobs that an older menisk freed: nothing holds them. */
  forgetOrphanContainers(): void;
  start(id: number, cost: number, at: Reading): void;
  /** The row of a run with its stop, undefined when the queue has none: another process may have ended its place. */
  rowStop(run: ProcessIdentity): { stop: StopState | undefined } | undefined;
  /** The place of a job is also the one of its command, which may outlive its `menisk run`. */
  holdFor(run: ProcessIdentity, command: ProcessIdentity): void;
  /** A run takes its own row out. */
  leave(run: ProcessIdentity): void;
  remove(id: number): void;
  /**
   * The one writer of the record of a stop, whoever makes it (`merged`): what changes nothing is not written. False
   * when the run has no row, so that nothing holds the stop.
   */
  keepStop(run: ProcessIdentity, news: StopState): boolean;
}

export interface TurnsReading {
  /** When this lane last served this session, null if it never did. */
  servedAt(lane: Lane, session: number): number | null;
  /** Every refusal that is written down, one that is forgotten included: the domain tells them apart. */
  refusals(): HeldRefusal[];
}

/** Whose turn it is: who was served, and who was refused and since when. */
export interface Turns extends TurnsReading {
  serve(lane: Lane, session: number, at: number): void;
  keepRefusal(refusal: HeldRefusal): void;
  endRefusal(key: RefusalKey): void;
}

export interface RunsReading {
  /** What the last runs of a task, and of commands of its kind, taught. */
  past(task: string): Past;
}

/** What past runs taught of the memory a task needs. */
export interface Runs extends RunsReading {
  saveRun(task: Task, run: Run): void;
}

export interface HistoryReading {
  /**
   * What jobs finished in `window` (epoch milliseconds, `recentWindow`), inside an act. Reads only: no history is
   * none. Each time comes with both clocks, the awake one null for a row that has none: the choice is `duration`'s.
   */
  finishedIn(window: Window): Finished[];
  /**
   * Inside an act, reads only, as `finishedIn`: for each session, the jobs it ran that ended in `window`, newest
   * first, at most `most` of them.
   */
  finishedSteps(window: Window, most: number): Map<number, FinishedStep[]>;
}

/** What jobs lived, for the days. */
export interface HistoryBook extends HistoryReading {
  /**
   * Keeps one job and removes a few rows that are no longer recent (`removeStale`), in an act of its own: what
   * decides or ends a job never depends on it. A `kept` job gets the time its command usually takes, on each clock.
   */
  remember(job: Remembered, now: number): void;
}

/** The checks that passed, by the content they passed on. */
export interface Passes {
  hasPassed(content: string, now: number): boolean;
  savePass(content: string, now: number): void;
  forgetPass(content: string): void;
}

export interface ModeReading {
  /** The mode chosen, undefined where none ever was. */
  chosenMode(): Choice | undefined;
}

/** The mode chosen, written. */
export interface ModeBook extends ModeReading {
  /** Inside an act. */
  chooseMode(mode: Mode, chosenAt: number): void;
}

/** What is known of the check for a newer version. */
export interface Updates {
  /** Inside an act. Reads only: a queue that never asked has none, and nothing is made for it. */
  updateCheck(): UpdateCheck | undefined;
  /** Inside an act. A question without an answer keeps the last answer. */
  saveUpdateCheck(askedAt: number, latest: string | null): void;
}

/**
 * What only looks at the queue: it writes nothing. A file replaced under it is read as it lies now. Its acts are read
 * acts, and a writer waits for the milliseconds one lasts.
 */
export interface QueueReading {
  readonly jobs: JobsReading;
  readonly turns: TurnsReading;
  readonly runs: RunsReading;
  readonly history: HistoryReading;
  readonly mode: ModeReading;
  /** One act: its wait is within what `attempt` allows, and `work` reads inside it. */
  readAct<T>(attempt: Attempt, work: () => T): T;
  /** Lets the file go, for good: a store is closed once, when its command ends. */
  close(): void;
}

/** The state of the queue, written: what decides and ends the jobs, in acts that are exclusive. */
export interface StoredQueue extends QueueReading {
  readonly jobs: Jobs;
  readonly turns: Turns;
  readonly runs: Runs;
  readonly history: HistoryBook;
  readonly passes: Passes;
  readonly mode: ModeBook;
  readonly updates: Updates;
  /** One act: exclusive, the one process at a time, so that what is read inside stays true until its end. */
  writeAct<T>(attempt: Attempt, work: () => T): T;
  /** Whether a queue lies where the store looked, said outside any act; none is made. */
  hasQueue(): boolean;
}
