import { type MachineRules, RulesFileError, readRules } from "../adapters/rules-file.ts";
import { PROGRAM } from "../domain/places.ts";
import { MENISK } from "../domain/project.ts";
import { queuedCaller } from "../domain/queued-form.ts";
import { meniskFile } from "./menisk-file.ts";
import { type Block, b, v } from "./terminal/blocks.ts";

/**
 * What an agent puts before a command must work where it is read: `menisk` when this PATH finds it,
 * else the program where the install put it, which the shell expands. A caller in your own rules stays.
 */
const defaultCaller = () => queuedCaller(Bun.which(MENISK) ? MENISK : PROGRAM);

/** Where the rules of this machine are written. */
export const rulesFile = () => meniskFile("rules.json");

export const machineRules = (file = rulesFile()): MachineRules => readRules(file, defaultCaller());

/** What a person must know of rules read without fault from `file`: that none is theirs. */
export function noRuleNotice({ rules }: MachineRules, file: string): Block | undefined {
  if (rules.length > 0) return undefined;
  return b.note(["Only the general rules apply: there is no rule in ", v.path(file), "."]);
}

/** What a person must know of the rules of this machine, undefined when all is well. */
export function rulesNotice(file = rulesFile()): Block | undefined {
  try {
    return noRuleNotice(machineRules(file), file);
  } catch (error) {
    if (!(error instanceof RulesFileError)) throw error;
    return b.warning([`No new job can start: ${error.message}`]);
  }
}
