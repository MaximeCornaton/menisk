import { KeyError } from "../adapters/key-error.ts";
import { NoAnswer, Unsupported } from "../adapters/no-answer.ts";
import { ReleaseError } from "../adapters/release.ts";
import { RulesFileError } from "../adapters/rules-file.ts";
import { AnswerLost } from "./answer.ts";
import { UsageError } from "./usage-error.ts";

/** The message says what to change; anything else is a bug, and needs its stack. */
export function isForThePerson(error: unknown): error is Error {
  if (
    [UsageError, RulesFileError, ReleaseError, NoAnswer, Unsupported, KeyError, AnswerLost].some(
      (kind) => error instanceof kind,
    )
  )
    return true;
  const code = error instanceof Error && "code" in error ? error.code : undefined;
  return typeof code === "string" && code.startsWith("ERR_PARSE_ARGS");
}
