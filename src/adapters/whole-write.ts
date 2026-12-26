import { write } from "node:fs";
import { isFileSystemError } from "./file-system-error.ts";

/** The two streams a program writes on, by their descriptors. */
const DESCRIPTORS = { output: 1, errors: 2 } as const;

/** Milliseconds before a pipe with no room is tried again: the first pause, then twice the one before, up to the last. */
const FIRST_PAUSE = 1;
const LAST_PAUSE = 100;

/** What a write says of a pipe that has no room and that does not wait. */
const NO_ROOM = "EAGAIN";

/**
 * Writes all of `text` on a stream of this process and waits until it was taken, however slowly; fails as the write
 * does. The one home of that rule, a plain function.
 *
 * It writes on the descriptor, away from the event loop, because a job shares these pipes. To read `process.stdout` or
 * `process.stderr` makes a pipe one that never waits, for the job too, which then loses what it writes; `console` loses
 * what such a pipe has no room for and says nothing; a synchronous write holds the timers and the signals of this
 * process for as long as nobody reads. A write that waits here holds none of them, only the natural end of the process.
 */
export async function writeWhole(stream: keyof typeof DESCRIPTORS, text: string): Promise<void> {
  let left = Buffer.from(text);
  let pause = FIRST_PAUSE;
  while (left.length > 0) {
    const taken = await writeSome(DESCRIPTORS[stream], left);
    left = left.subarray(taken);
    if (taken > 0) pause = FIRST_PAUSE;
    else {
      await Bun.sleep(pause);
      pause = Math.min(pause * 2, LAST_PAUSE);
    }
  }
}

/** The number of bytes that one write took, 0 when there was no room. */
function writeSome(descriptor: number, bytes: Uint8Array): Promise<number> {
  return new Promise((resolve, reject) => {
    write(descriptor, bytes, (error, taken) => {
      if (!error) resolve(taken);
      else if (isFileSystemError(error) && error.code === NO_ROOM) resolve(0);
      else reject(error);
    });
  });
}
