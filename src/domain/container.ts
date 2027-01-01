import type { GuardEnding, PassedThrough } from "./exits.ts";
import type { JobMemory } from "./memory.ts";
import type { ProcessIdentity, Roster } from "./processes.ts";
import type { MadeStep, StepOrder, StopRecord, StopState } from "./stop-record.ts";
import type { Environment } from "./workers.ts";

/** What the guard and the wrapper say to each other; a guard that speaks another one does not start. */
export const PROTOCOL = 1;

/** Milliseconds a guard gives its command to end after its wrapper died: SIGTERM, then SIGKILL. */
export const GUARD_GRACE = 2_000;

/**
 * What the operating system keeps of a job: every process that was started inside it, and nothing else.
 * A session on macOS and Linux, led by the guard. A system adds its own kind, and the queue stores
 * the kind and one text beside it.
 */
export type Container = {
  kind: "session";
  /** The pid of the process that leads it. */
  id: number;
  /** When that process started: the number of a session that has ended is given again to another one. */
  born: string;
};

/** A command that runs, in a container or without one. */
export interface Running {
  /**
   * Its status once it ended. Undefined when nobody can tell how it ended: the guard of its container
   * went without a report, which is not an end.
   */
  exited: Promise<PassedThrough | undefined>;
  /**
   * Milliseconds of processor the command and the descendants it waited for used, told once `exited` gave its
   * status: a floor, since what nobody waited for is not in it. Undefined where nobody can tell, which is never 0.
   */
  processorTime(): number | undefined;
  /** What all of it needs now. Throws `NoAnswer` when the system does not tell which processes those are. */
  measure(): JobMemory;
  /**
   * Gives the command the signal its wrapper received, as it would have reached it without a wrapper: to the
   * process group of the command, and to no other. What the command started in other groups is reached by `stop`.
   */
  forward(signal: NodeJS.Signals): void;
  /**
   * Asks all of it to end, and forces what is left after `grace` ms. Never touches what is not part of it, and
   * never fails for want of a list of the processes: `say` is told when only part of it could be stopped. Gives its
   * stop when something of it was still there at the end, undefined when nothing was.
   */
  stop(
    grace: number,
    say: (text: string) => void,
    record: StopRecord,
  ): Promise<StopState | undefined>;
  /** Why the command could not be started, once the job has ended. */
  said?(): string | undefined;
  /** The wrapper leaves: nothing of it waits for the command any more. */
  detach(): void;
}

/** A command in a container, created and kept from running until `release`. */
export interface Contained extends Running {
  container: Container;
  /** What the place of the job is held for. */
  command: ProcessIdentity;
  /** Lets it run, once the queue has recorded the job. */
  release(): void;
  /** It will never run. */
  abort(): void;
}

/** Said when no container can be made, and the command runs as before containers. */
export class NoContainer extends Error {}

/**
 * What each system answers about containers. It gives facts; whether to use one is the application's.
 * The start is one sequence everywhere: `start`, the rows of the queue, `release`. A system whose
 * command exists only once it is created starts it suspended and resumes it in `release`.
 */
export interface Containers {
  /**
   * The first thing `menisk run` does, before it starts any process: a system whose jobs must join
   * something before anything runs joins it here. Nothing on macOS and Linux.
   */
  enter(): void;
  /** The program has a controlling terminal, which keeps its own way of reaching a command. */
  hasTerminal(): boolean;
  /** Throws `NoContainer` when this one cannot be made, as in a folder that cannot be entered. */
  start(command: readonly string[], env: Environment, folder: string): Promise<Contained>;
  /**
   * The processes that are in it now, without the ones that only watch it (the guard). Throws
   * `NoAnswer` when the system does not tell, which is never "none". A stop gives its `roster`: it holds what
   * its earlier looks found, and keeps what this one finds.
   */
  members(container: Container, wrapper: ProcessIdentity, roster?: Roster): number[];
  /** What its members need now, the guard apart: the one measure, for the peak and for `status`. */
  memory(container: Container, wrapper: ProcessIdentity): JobMemory;
  /**
   * One step of its stop by who does not wait on it, a sweep: a look from what `roster` holds, and the send of the
   * signal made from that look, for after the stop it gives is written and committed.
   */
  step(container: Container, roster: Roster, order: StepOrder): MadeStep;
  /**
   * The body of the process that `start` runs behind the command, for a system whose containers need one
   * (a session needs a leader that outlives the wrapper). Gives its exit status.
   */
  guard?(protocol: number, command: readonly string[]): Promise<GuardEnding>;
}
