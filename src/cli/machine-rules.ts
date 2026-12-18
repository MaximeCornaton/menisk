import { type MachineRules, RulesFileError, readRules } from "../adapters/rules-file.ts";
import { PROGRAM } from "../domain/hook-file.ts";
import { meniskFile } from "./menisk-file.ts";
import { type Block, b, v } from "./terminal/blocks.ts";

/**
 * What an agent puts before a command must work where it is read: `menisk` when this PATH finds it,
 * else the program where the install put it, which the shell expands. A caller in your own rules stays.
 */
const defaultCaller = () => `${Bun.which("menisk") ? "menisk" : PROGRAM} run --`;

export const machineRules = (): MachineRules =>
  readRules(meniskFile("rules.json"), defaultCaller());

/** What a person must know of the rules of this machine, undefined when all is well. */
export function rulesNotice(): Block | undefined {
  try {
    if (machineRules().rules.length > 0) return undefined;
    return b.note([
      "Only the general rules apply: there is no rule in ",
      v.path(meniskFile("rules.json")),
      ".",
    ]);
  } catch (error) {
    if (!(error instanceof RulesFileError)) throw error;
    return b.warning([`No new job can start: ${error.message}`]);
  }
}
