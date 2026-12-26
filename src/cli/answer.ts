import { readerGone } from "../adapters/reader-gone.ts";

/** The answer could not be written, on a full disk for one: it is said, since a part of it would pass for the whole. */
export class AnswerLost extends Error {}

/**
 * Writes the answer of a command on the standard output, and waits until all of it was taken, however slowly: the one
 * way out of an answer. A reader that closes early (`| head -1`) has what it wanted, so that ends well.
 *
 * It is the stream of the process because only that is right for every reader. To read `process.stdout.isTTY` makes a
 * pipe one that never waits: `console.log` and a synchronous write then lose what the pipe has no room for (all but
 * 64 KB) and say nothing, and `Bun.write` spins until the reader comes back.
 */
export async function answer(text: string): Promise<void> {
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  const failed = (error: Error) => {
    if (readerGone(error)) resolve();
    else reject(new AnswerLost(`the answer could not be written: ${error.message}`));
  };
  // A failed write is told to its callback and as an event, which ends the program when nobody listens.
  process.stdout.once("error", failed);
  process.stdout.write(`${text}\n`, (error) => {
    if (error) return failed(error);
    process.stdout.off("error", failed);
    resolve();
  });
  await promise;
}
