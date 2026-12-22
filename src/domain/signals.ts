/** The signals that ask a program to end, the ones a terminal and a shell send. */
export const ENDING_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
export type EndingSignal = (typeof ENDING_SIGNALS)[number];

/** Their numbers, the same on every system Menisk runs on. */
const NUMBERS: Record<EndingSignal, number> = { SIGHUP: 1, SIGINT: 2, SIGTERM: 15 };
/** What a shell adds to the number of the signal that ended a command, to tell its exit status. */
const SHELL_SIGNAL_BASE = 128;

/** What a shell says of a command it cannot start. */
export const NOT_FOUND_STATUS = 127;

/** The exit status of a program that ended by `signal`, as a shell tells it: 130 for SIGINT, 143 for SIGTERM. */
export function exitCodeOf(signal: EndingSignal): number {
  return SHELL_SIGNAL_BASE + NUMBERS[signal];
}
