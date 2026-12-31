import {
  BIG,
  COMMANDS_MEASURED,
  cubesIn,
  type Group,
  MEASURED,
  SMALL,
  shareOf,
} from "../measured.ts";
import type { Words } from "./words.ts";

/**
 * What the page says of the measured commands (site/measured.ts), in the reader's words: every count and every share
 * is computed from the cubes and written by the formatters of the language, none of them here.
 */

/** The title of "Your memory": how few commands take how much of the memory. */
export const memoryTitle = (words: Words): string =>
  words.memory.title(
    words.count(cubesIn(BIG)),
    words.count(cubesIn(MEASURED)),
    words.fraction(shareOf(BIG)),
  );

/** The two sides of the balance: how many cubes each holds, and its share of the memory. */
export function sidesOf(words: Words): { cubes: string; share: string }[] {
  const { big, few } = words.memory;
  const side = (groups: readonly Group[], what: string) => ({
    cubes: `${words.figure(cubesIn(groups))} ${what}`,
    share: words.percent(shareOf(groups)),
  });
  return [side(BIG, big), side(SMALL, few)];
}

/** What stands under the balance: how many commands its cubes come from, and where. */
export const measuredNote = (words: Words): string =>
  words.memory.measured(words.count(COMMANDS_MEASURED));
