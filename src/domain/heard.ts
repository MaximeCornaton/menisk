import { type NormalLine, staysHere } from "./command-line.ts";
import type { Rule } from "./rule.ts";
import { readTool } from "./tool-reading.ts";
import { nameOf } from "./words.ts";

/**
 * Whether the hook has to judge a command, told from its words and the rules of the person alone, so that a light line
 * costs nothing more. It is one a rule of theirs speaks of, or a line of a tool of the table that is heavy or left to the
 * expressions, and that ends by itself. What a runner of JavaScript starts is judged too when nothing of it is known to be
 * heavy, as its own runs may say. Never a command of Menisk, or one written behind the `caller` already.
 */
export function hears(line: NormalLine, own: readonly Rule[], caller?: string): boolean {
  const { raw, words } = line;
  const written = raw.join(" ");
  if (!staysHere(line) || nameOf(words[0]) === "menisk") return false;
  if (caller !== undefined && written.startsWith(`${caller} `)) return false;
  if (own.some(({ match }) => match.exec(words.join(" ")) ?? match.exec(written))) return true;
  const reading = readTool(words);
  if (reading === undefined || reading.stays || reading.what === "question") return false;
  return reading.what !== "quiet" || reading.program > 0;
}
