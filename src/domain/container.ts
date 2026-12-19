import type { Ladder } from "./end-of-place.ts";
import type { ProcessIdentity } from "./processes.ts";
import type { Environment } from "./workers.ts";

/** What the guard and the wrapper say to each other; a guard that speaks another one does not start. */
export const PROTOCOL = 1;

/** Milliseconds a write that must be done is waited for while the database is busy. */
export const CRITICAL_WAIT = 60_000;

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

/** A command that runs, in a container or beside the queue. */
export interface Running {
  /**
   * Its status once it ended. Undefined when nobody can tell how it ended: the guard of its container
   * went without a report, which is not an end.
   */
  exited: Promise<number | undefined>;
  /** GB that all of it needs now. Throws `NoAnswer` when the system does not tell. */
  measure(): number;
  /**
   * The stop of all of it, one ladder: it notes what the job holds, gives the command the signal asked for
   * (when INT or HUP, as it would have reached it without a wrapper: to its process group only), leaves it
   * `answer` ms to end, asks all of it to end (TERM), forces what is left after `grace` ms. What it holds is
   * looked at again all along, and the moment to answer ends when nothing is left or the command has ended.
   * Never touches what is not part of the job. Throws `NoAnswer` when the system does not list the processes.
   */
  stop(patience: Ladder, asked?: NodeJS.Signals): Promise<void>;
  /**
   * The same ladder on the group of the command alone: what `stop` falls back to when the system does not
   * list the processes (`NoAnswer`), so the job is never left running.
   */
  stopGroup(patience: Ladder, asked?: NodeJS.Signals): Promise<void>;
  /** What the guard said of a command it could not start, once the job has ended. */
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
  /** Throws `NoContainer` when this one cannot be made. */
  start(command: readonly string[], env: Environment): Promise<Contained>;
  /**
   * The processes that are in it now, without the ones that only watch it (the guard). Throws
   * `NoAnswer` when the system does not tell, which is never "none".
   */
  members(container: Container, wrapper: ProcessIdentity): number[];
  /** GB that its members need now, the guard apart: the one measure, for the peak and for `status`. */
  memory(container: Container, wrapper: ProcessIdentity): number;
  /**
   * One step of the end of a job that nobody watches, never waiting: asks every member to end, or forces
   * them. The caller sees to the time between the two.
   */
  stop(container: Container, wrapper: ProcessIdentity, force: boolean): void;
  /**
   * The body of the process that `start` runs behind the command, for a system whose containers need one
   * (a session needs a leader that outlives the wrapper). Gives its exit status.
   */
  guard?(protocol: number, command: readonly string[]): Promise<number>;
}
