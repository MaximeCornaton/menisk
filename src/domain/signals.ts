/** The signals that ask a program to end, the ones a terminal and a shell send. */
export const ENDING_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

/**
 * The number of each signal Menisk names, the same on every system it runs on. A signal that cannot be caught
 * (SIGKILL) has one too, and is not in `ENDING_SIGNALS`: nothing may register a handler for it.
 */
const SIGNAL_NUMBERS = { SIGHUP: 1, SIGINT: 2, SIGKILL: 9, SIGTERM: 15 } as const;
export type NamedSignal = keyof typeof SIGNAL_NUMBERS;

/** What a shell adds to the number of the signal that ended a command, to tell its exit status. */
const SHELL_SIGNAL_BASE = 128;

/** The exit status of a program that ended by `signal`, as a shell tells it: 130 for SIGINT, 137 for SIGKILL, 143 for SIGTERM. */
export function exitCodeOf(signal: NamedSignal): number {
  return SHELL_SIGNAL_BASE + SIGNAL_NUMBERS[signal];
}
