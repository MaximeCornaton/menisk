// Of the variables of its runtime by which the folder a program of Bun is started in can change how it runs, by code of
// its own inside it, by ending it with the shell that started it or by having it write over a file, those that can be
// written over, not all, and how a built program is made not to read them: its runtime looks for each under a name nobody
// sets. No flag of the build turns them off. Pure. Not part of the program.
import { Refusal } from "./refusal.ts";

export const RUNTIME_NAMES = [
  "BUN_OPTIONS",
  "BUN_BE_BUN",
  "BUN_FEATURE_FLAG_NO_ORPHANS",
  "BUN_INSPECT",
  "BUN_INSPECT_CONNECT_TO",
  "BUN_BYTECODE_ORDER_OUT",
  "BUN_BYTECODE_DIGEST_OUT",
] as const;

/** What the name of the runtime is written over with: as long, so that nothing of the program moves. */
const NOBODY_SETS = "MSK";

/**
 * Where a program holds a name by itself, between two NUL: that is what its runtime gives the system to look for. The
 * same letters stand elsewhere, inside longer names and in the text of its scripts.
 */
function placesOf(program: Buffer, name: string): number[] {
  const whole = Buffer.from(`\0${name}\0`, "latin1");
  const places: number[] = [];
  for (let at = program.indexOf(whole); at >= 0; at = program.indexOf(whole, at + 1))
    places.push(at + 1);
  return places;
}

/**
 * The bytes of a program that reads none of `RUNTIME_NAMES`. A name that is not there exactly once is a runtime this
 * was not written for: it is refused, and nothing is given.
 */
export function withoutRuntimeNames(program: Buffer): Buffer {
  const made = Buffer.from(program);
  for (const name of RUNTIME_NAMES) {
    const places = placesOf(program, name);
    const [place] = places;
    if (place === undefined || places.length > 1)
      throw new Refusal(
        `the program holds ${name} ${places.length} times as a name, not once: no program was made`,
      );
    made.write(NOBODY_SETS, place, "latin1");
  }
  return made;
}
