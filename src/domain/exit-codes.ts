import { exitCodeOf } from "./signals.ts";

/** The status of a command that ended well, in every protocol: the one home of "0 is a pass". */
export const SUCCESS_STATUS = 0;

/** Whether a status says that its program ended well. Every reader of a status asks this, and none compares with 0. */
export function succeeded(status: number): boolean {
  return status === SUCCESS_STATUS;
}

/**
 * The exit codes of `menisk run` and of the end of the program (`src/cli/main.ts`), each named by its meaning for a
 * shell: the one home of their numbers. The documents list exactly these. A command that ran gives its own code; the
 * others are the ones a shell gives.
 */
export const EXIT_CODES = Object.freeze({
  passed: SUCCESS_STATUS,
  /**
   * The catch-all of a shell: nobody saw the command end, it was not started (the queue stayed busy, or its folder is
   * gone or cannot be entered), or Menisk crashed on a bug.
   */
  catchAll: 1,
  /** A message for the person: refused by a rule, an error in the arguments or in rules.json, a machine or a database that did not answer, or an answer that could not be written. */
  forThePerson: 2,
  /** The code of `timeout`, for a time limit that passed. */
  tooLong: 124,
  /** What a shell says of a program that is there and cannot be run. */
  notExecutable: 126,
  /** What a shell says of a program that is not there. */
  notFound: 127,
  /** What a shell says of a command killed, which is what the system does to one that is out of memory. */
  runaway: exitCodeOf("SIGKILL"),
  stopped: exitCodeOf("SIGTERM"),
} as const);

/**
 * What the guard of a container says of itself: the status of its command is passed through, and
 * these are the ends of its own. Its protocol is the wrapper's, not a shell's: only `noGuard` and
 * `otherProtocol` are a failure of the guard itself.
 */
export const GUARD_EXIT_CODES = Object.freeze({
  /** The wrapper went away before it said `go`: nothing was started. */
  notAsked: 0,
  /** Nothing here can lead a session: this system has no guard, or the guard cannot name itself. */
  noGuard: 2,
  /** The wrapper speaks another protocol. */
  otherProtocol: 2,
  /** A command that could not be started: see `StartFailure`. */
  catchAll: EXIT_CODES.catchAll,
  notExecutable: EXIT_CODES.notExecutable,
  notFound: EXIT_CODES.notFound,
  /** The wrapper died: the session was ended with the signal that stops. */
  wrapperGone: exitCodeOf("SIGTERM"),
} as const);

/**
 * The exit codes of the hook are those of the protocol of the agents, not those of `menisk run`. A refusal is said on
 * stdout with a 0. A failure of Menisk is said on stderr with a 1, which the `|| exit 0` of the
 * stored line turns into a pass for every agent: work never stops because Menisk is broken.
 */
export const HOOK_EXIT_CODES = Object.freeze({
  /**
   * Nothing to say: a command under the queue, one that is not for it, one the system cannot weigh, or
   * one no rule refuses.
   */
  nothingToSay: 0,
  /** A refusal, said on stdout. */
  answered: 0,
  /** A failure of Menisk. */
  nonBlockingError: 1,
} as const);
