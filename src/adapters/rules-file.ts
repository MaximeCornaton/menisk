// The rules file as it lies on the disk. Light: what reads its text (`rules-format.ts`) is loaded only when there is one.
import { readFileSync } from "node:fs";
import type { Rule } from "../domain/rule.ts";
import { cannotBeRead, isFileSystemError, readIfThere } from "./file-system-error.ts";
import { RulesFileError } from "./rules-file-error.ts";

export interface MachineRules {
  /** In the order they are tried. */
  rules: Rule[];
  /** What the file says an agent puts before a command to queue it, undefined when it says nothing. */
  caller: string | undefined;
}

/** The rules written at `path`, none when nothing lies there. A wrong file throws, and the error names it. */
export async function readRules(path: string): Promise<MachineRules> {
  let content: string | undefined;
  try {
    content = readIfThere(path, (file) => readFileSync(file, "utf8"));
  } catch (error) {
    if (!isFileSystemError(error)) throw error;
    throw new RulesFileError(cannotBeRead(path, error));
  }
  if (content === undefined) return { rules: [], caller: undefined };
  const { parseRules } = await import("./rules-format.ts");
  try {
    return parseRules(content);
  } catch (error) {
    if (error instanceof RulesFileError) throw new RulesFileError(`${path}: ${error.message}`);
    throw error;
  }
}
