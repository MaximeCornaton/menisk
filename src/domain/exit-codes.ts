import { exitCodeOf } from "./signals.ts";

/**
 * The exit codes of `menisk run` and of the end of the program (`src/cli/main.ts`), each named by its meaning for a
 * shell: the one home of their numbers. The documents list exactly these. A command that ran gives its own code; the
 * others are the ones a shell gives.
 */
export const EXIT_CODES = {
  passed: 0,
  /** The catch-all of a shell: nobody saw the command end, it was not started (the queue stayed busy), or Menisk crashed on a bug. */
  catchAll: 1,
  /** A message for the person: refused by a rule, an error in the arguments or in rules.json, or a machine or a database that did not answer. */
  forThePerson: 2,
  /** The code of `timeout`, for a time limit that passed. */
  tooLong: 124,
  /** What a shell says of a command killed, which is what the system does to one that is out of memory. */
  runaway: exitCodeOf("SIGKILL"),
  stopped: exitCodeOf("SIGTERM"),
} as const;

/**
 * What the guard of a container says of itself: the status of its command is passed through, and
 * these are the ends of its own. Its protocol is the wrapper's, not a shell's: only `noGuard` and
 * `otherProtocol` are a failure of the guard itself.
 */
export const GUARD_EXIT_CODES = {
  /** The wrapper went away before it said `go`: nothing was started. */
  notAsked: 0,
  /** This system has no guard to lead a session. */
  noGuard: 2,
  /** The wrapper speaks another protocol. */
  otherProtocol: 2,
  /** What a shell says of a command it cannot start. */
  notFound: 127,
  /** The wrapper died: the session was ended with the signal that stops. */
  wrapperGone: exitCodeOf("SIGTERM"),
} as const;
