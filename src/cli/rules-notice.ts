// What a person is told of the rules of this machine, drawn: kept apart from their owner, which the hook loads.
import type { MachineRules } from "../adapters/rules-file.ts";
import { RulesFileError } from "../adapters/rules-file-error.ts";
import { machineRules, rulesFile } from "./machine-rules.ts";
import { type Block, b, v } from "./terminal/blocks.ts";

/** What a person must know of rules read without fault from `file`: that none is theirs. */
export function noRuleNotice({ rules }: MachineRules, file: string): Block | undefined {
  if (rules.length > 0) return undefined;
  return b.note(["Only the general rules apply: there is no rule in ", v.path(file), "."]);
}

/** What a person must know of the rules of this machine, undefined when all is well. */
export async function rulesNotice(file = rulesFile()): Promise<Block | undefined> {
  try {
    return noRuleNotice(await machineRules(file), file);
  } catch (error) {
    if (!(error instanceof RulesFileError)) throw error;
    return b.warning([`No new job can start, and no agent is told to queue: ${error.message}`]);
  }
}
