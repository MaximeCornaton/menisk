import { succeeded } from "../domain/exit-codes.ts";
import { within } from "./within.ts";

interface Question {
  env: Record<string, string | undefined>;
  /** Milliseconds of awake time the program has to answer. */
  limit: number;
}

/**
 * What a program that Menisk chose prints when it is asked something. Undefined when it gives no answer: it cannot be
 * started, someone stopped it, it fails, its answer was not whole within the limit, or it said nothing, since every
 * question asked this way has an answer. One that outlasts the limit is killed.
 */
export async function askProgram(
  command: readonly string[],
  { env, limit }: Question,
): Promise<string | undefined> {
  let child: Bun.Subprocess<"ignore", "pipe", "ignore">;
  try {
    child = Bun.spawn([...command], { env, stdin: "ignore", stdout: "pipe", stderr: "ignore" });
  } catch {
    return undefined;
  }
  const reader = child.stdout.getReader();
  // Read while it runs, since a long answer fills its pipe. One limit for both: a child of the program can hold the
  // pipe open long after it, and the reading left open would hold this process.
  const ended = await within(limit, Promise.all([textOf(reader), child.exited]));
  if (ended === undefined) {
    child.kill("SIGKILL");
    await reader.cancel();
    return undefined;
  }
  const [answer, code] = ended;
  return succeeded(code) && answer !== "" ? answer : undefined;
}

/** All that is read until the end, or until the reader is cancelled. */
async function textOf(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<string> {
  const decoder = new TextDecoder();
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    text += decoder.decode(value, { stream: true });
  }
}
