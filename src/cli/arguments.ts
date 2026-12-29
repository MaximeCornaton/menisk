import { isPositive, isTimeout, LONGEST_TIMEOUT } from "../domain/rule.ts";
import { ownWords } from "./own-words.ts";
import { UsageError } from "./usage-error.ts";

export function positive(option: string, value: string): number {
  const number = Number(value);
  if (!isPositive(number)) throw new UsageError(`${option} takes a positive number`);
  return number;
}

export function minutes(option: string, value: string): number {
  const number = positive(option, value);
  if (!isTimeout(number)) {
    throw new UsageError(`${option} takes at most ${LONGEST_TIMEOUT} minutes, which is 24 hours`);
  }
  return number;
}

/** The options of Menisk come before "--", the command and its own options after it. */
export function splitCommand(args: string[]): { options: string[]; command: string[] } {
  const at = args.indexOf("--");
  const command = at < 0 ? [] : args.slice(at + 1);
  if (command.length === 0) throw new UsageError("the command to run comes after --");
  return { options: ownWords(args), command };
}

export function noArguments(command: string, args: string[]): void {
  if (args.length > 0) throw new UsageError(`${command} takes no argument`);
}
