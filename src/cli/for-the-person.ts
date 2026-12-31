import { KeyError } from "../adapters/key-error.ts";
import { NoAnswer, Unsupported } from "../adapters/no-answer.ts";
import { ReleaseError } from "../adapters/release.ts";
import { RulesFileError } from "../adapters/rules-file-error.ts";
import { AnswerLost } from "./answer.ts";
import { UsageError } from "./usage-error.ts";

/** The words typed were not the ones the command takes: its help says which are. */
export function isOfTheCommandLine(error: Error): boolean {
  if (error instanceof UsageError) return true;
  const code = "code" in error ? error.code : undefined;
  return typeof code === "string" && code.startsWith("ERR_PARSE_ARGS");
}

/** The message says what to change; anything else is a bug, and needs its stack. */
export function isForThePerson(error: unknown): error is Error {
  if (!(error instanceof Error)) return false;
  return (
    isOfTheCommandLine(error) ||
    [RulesFileError, ReleaseError, NoAnswer, Unsupported, KeyError, AnswerLost].some(
      (kind) => error instanceof kind,
    )
  );
}
