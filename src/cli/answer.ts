import { readerGone } from "../adapters/reader-gone.ts";
import { writeWhole } from "../adapters/whole-write.ts";

/** The answer could not be written, on a full disk for one: it is said, since a part of it would pass for the whole. */
export class AnswerLost extends Error {}

/**
 * Writes the answer of a command on the standard output, and waits until all of it was taken: the one way out of an
 * answer. A reader that closes early (`| head -1`) has what it wanted, so that ends well.
 */
export async function answer(text: string): Promise<void> {
  try {
    await writeWhole("output", `${text}\n`);
  } catch (error) {
    if (readerGone(error)) return;
    const why = error instanceof Error ? error.message : String(error);
    throw new AnswerLost(`the answer could not be written: ${why}`);
  }
}
