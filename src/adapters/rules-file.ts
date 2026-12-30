// The rules file as it lies on the disk. Light: what reads its text (`rules-format.ts`) is loaded only when there is one.
import { readFileSync } from "node:fs";
import { MENISK } from "../domain/project.ts";
import { queuedCaller } from "../domain/queued-form.ts";
import type { Rule } from "../domain/rule.ts";
import { cannotBeRead, isFileSystemError, readIfThere } from "./file-system-error.ts";

/** The rules file is wrong: its message is for the person who wrote it. */
export class RulesFileError extends Error {}

export interface MachineRules {
  /** In the order they are tried. */
  rules: Rule[];
  /** What an agent of this machine puts before a command to queue it. */
  caller: string;
}

export const DEFAULT_CALLER = queuedCaller(MENISK);

/** The rules written at `path`, none when nothing lies there. A wrong file throws, and the error names it. */
export async function readRules(path: string, caller = DEFAULT_CALLER): Promise<MachineRules> {
  let content: string | undefined;
  try {
    content = readIfThere(path, (file) => readFileSync(file, "utf8"));
  } catch (error) {
    if (!isFileSystemError(error)) throw error;
    throw new RulesFileError(cannotBeRead(path, error));
  }
  if (content === undefined) return { rules: [], caller };
  const { parseRules } = await import("./rules-format.ts");
  try {
    return parseRules(content, caller);
  } catch (error) {
    if (error instanceof RulesFileError) throw new RulesFileError(`${path}: ${error.message}`);
    throw error;
  }
}
