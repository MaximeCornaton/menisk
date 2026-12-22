import type { System } from "../../domain/system.ts";
import { readableStart, SIGNAL_OF, signalTo } from "../stop.ts";

/**
 * `System.end` of macOS and Linux, made by a factory function over the reader of starts (a test gives its own): the start is read just before the signal, and a process whose start reads
 * differently is not the one that was found (it has ended, or its pid was given again). A start that cannot be
 * read at either read is the same one: a setuid program on macOS is still signalled.
 */
export const posixEnd =
  (startOf: (pid: number) => string | undefined, signal = signalTo): System["end"] =>
  ({ pid, born }, how) => {
    if (readableStart(startOf, pid) !== born) return;
    signal(pid, SIGNAL_OF[how]);
  };
