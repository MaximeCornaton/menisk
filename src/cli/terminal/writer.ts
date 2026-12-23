/**
 * The one writer of the terminal for a screen. It never blocks: a terminal that stops reading (a window that is
 * stopped, a session that hangs) leaves its text waiting, and the process goes on with its timers and its
 * signals. Its error is the one channel that says the terminal is gone: a write that fails, whatever the reason
 * (EIO, EPIPE, EBADF, ...), says it once.
 */
import { createWriteStream, writeSync } from "node:fs";
import { within } from "../../adapters/within.ts";

export interface Writer {
  /** Whether what was written has all reached the terminal: a screen draws a new picture only then. */
  readonly idle: boolean;
  /** Queues the text, in order after what was written before. */
  write: (text: string) => void;
  /**
   * Queues the text and waits until the terminal took it, at most `bound` milliseconds, or until it is gone.
   * A terminal that did not take it in time is stalled (`terminalStalled`), for good.
   */
  flush: (text: string, bound: number) => Promise<void>;
  /** Lets go of the terminal: nothing is written after it. */
  close: () => void;
  /** The last try, for a process that is exiting and can wait for nothing: one write, never repeated. */
  lastTry: (text: string) => void;
}

export interface Listener {
  /** The terminal is gone: said once. */
  gone: () => void;
  /** What was written has all reached the terminal, after a write that left it waiting. */
  free: () => void;
}

let stalled = false;

/**
 * The fact that a write to the terminal waits and cannot be cancelled: the terminal stopped taking output. It
 * holds the process, since an exit waits for it, and changing the modes of the terminal waits for it too. The
 * writer is the only one that learns it. The screen reads it not to touch the modes and not to write more, and
 * the exit of the program (`main.ts`) reads it to leave at once, whatever the program was doing and however it
 * ended: nothing may be written to this terminal after.
 */
export const terminalStalled = (): boolean => stalled;

/** The writer of the terminal that is this process's output. */
export function terminalWriter({ gone, free }: Listener): Writer {
  const stream = createWriteStream("", { fd: 1, autoClose: false });
  let pending = 0;
  let lost = false;
  // The flushes that wait: the one failure of the stream settles them all, so that none listens to it itself.
  const waiting = new Set<() => void>();
  const fail = () => {
    if (lost) return;
    lost = true;
    pending = 0;
    for (const settle of waiting) settle();
    gone();
  };
  stream.on("error", fail);
  const write = (text: string, done?: () => void) => {
    if (lost) return done?.();
    pending++;
    stream.write(text, (error) => {
      if (error) return fail();
      pending--;
      done?.();
      if (pending === 0) free();
    });
  };
  return {
    get idle() {
      return pending === 0;
    },
    write: (text) => write(text),
    flush: async (text, bound) => {
      if (lost) return;
      const taken = Promise.withResolvers<"taken">();
      const settle = () => taken.resolve("taken");
      waiting.add(settle);
      write(text, settle);
      try {
        if ((await within(bound, taken.promise)) === undefined) stalled = true;
      } finally {
        waiting.delete(settle);
      }
    },
    close: () => stream.destroy(),
    lastTry: (text) => {
      try {
        writeSync(1, text);
      } catch {
        // Nothing can be done for a terminal that does not take it.
      }
    },
  };
}
