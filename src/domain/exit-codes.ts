import { exitCodeOf } from "./signals.ts";

/**
 * The exit codes of the program, each by what it says: the one home of their numbers. The documents list exactly
 * these. A command that ran gives its own code; the others are the ones a shell gives.
 */
export const EXIT_CODES = {
  passed: 0,
  /** Nobody saw the command end, it was not started (the queue stayed busy), or Menisk crashed on a bug. */
  lost: 1,
  /** Refused by a rule, or an error in the arguments or in rules.json. */
  refused: 2,
  /** The code of `timeout`, for a time limit that passed. */
  tooLong: 124,
  /** What a shell says of a command killed, which is what the system does to one that is out of memory. */
  runaway: exitCodeOf("SIGKILL"),
  stopped: exitCodeOf("SIGTERM"),
} as const;
