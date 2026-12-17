import { type MachineRules, RulesFileError, readRules } from "../adapters/rules-file.ts";
import { meniskFile } from "./menisk-file.ts";

export const machineRules = (): MachineRules => readRules(meniskFile("rules.json"));

/** What a person must know of the rules of this machine, undefined when all is well. */
export function rulesNotice(): string | undefined {
  try {
    if (machineRules().rules.length > 0) return undefined;
    return `only the general rules apply: there is no rule in ${meniskFile("rules.json")}`;
  } catch (error) {
    if (!(error instanceof RulesFileError)) throw error;
    return `no new job can start: ${error.message}`;
  }
}
