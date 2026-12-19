/**
 * The one writer of the terminal for a screen. It never blocks: a terminal that stops reading (a window that is
 * stopped, a session that hangs) leaves its text waiting, and the process goes on with its timers and its
 * signals. Its error is the one channel that says the terminal is gone: a write that fails, whatever the reason
 * (EIO, EPIPE, EBADF, ...), says it once.
 */
import { createWriteStream, writeSync } from "node:fs";

export interface Writer {
  /** Whether what was written has all reached the terminal: a screen draws a new picture only then. */
  readonly idle: boolean;
  /** Queues the text, in order after what was written before. */
  write: (text: string) => void;
  /**
   * Queues the text and waits until the terminal took it, at most `bound` milliseconds, or until it is gone.
   * Says whether it took it in time: a write that was not taken cannot be cancelled, and holds the process.
   */
  flush: (text: string, bound: number) => Promise<boolean>;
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

/** The writer of the terminal that is this process's output. */
export function terminalWriter({ gone, free }: Listener): Writer {
  const stream = createWriteStream("", { fd: 1, autoClose: false });
  let pending = 0;
  let lost = false;
  const fail = () => {
    if (lost) return;
    lost = true;
    pending = 0;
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
    flush: (text, bound) =>
      new Promise((resolve) => {
        if (lost) return resolve(true);
        const timer = setTimeout(() => resolve(false), bound);
        write(text, () => {
          clearTimeout(timer);
          resolve(true);
        });
        // Gone while it waited: nothing will call back, and nothing is left to hold the process.
        stream.once("error", () => {
          clearTimeout(timer);
          resolve(true);
        });
      }),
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
