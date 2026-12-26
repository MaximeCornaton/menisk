import { writeWhole } from "../adapters/whole-write.ts";
import { forAgent } from "./terminal/terminal.ts";

/** Settles once every message said so far was taken. It never fails. */
let taken: Promise<void> = Promise.resolve();

/**
 * Queues a text on the standard error, after what was said before it. A text that cannot be written is let go, whatever
 * the reason: nobody reads any more, or the disk is full, and this is the channel where that would be said. The exit
 * code stays the one of the command: a message is never its answer.
 */
function queue(text: string): Promise<void> {
  taken = taken.then(() => writeWhole("errors", `${text}\n`)).catch(() => {});
  return taken;
}

/**
 * Says a line of the program's own, on the channel that is not the answer: with `sayBug`, the one way out of a message.
 * It returns at once, so that nothing which holds a place in the queue waits for a reader. What it gives settles once
 * the line was taken, for a caller that has something to write after it. The process does not end by itself before that.
 */
export const say = (message: string): Promise<void> => queue(`menisk: ${forAgent(message)}`);

/** Says a bug with its stack, as the runtime does of an error that nobody caught. */
export const sayBug = (error: unknown): Promise<void> => queue(Bun.inspect(error));
