// The one owner of the rules file of this machine for the program: where it is, how it is read, and what a wrong one
// does. A facade over `readRules`, light: the hook loads it before every command, so it draws nothing.
import { type MachineRules, readRules } from "../adapters/rules-file.ts";
import { PROGRAM } from "../domain/places.ts";
import { MENISK } from "../domain/project.ts";
import { queuedCaller } from "../domain/queued-form.ts";
import { meniskFile } from "./menisk-file.ts";

/**
 * What an agent puts before a command must work where it is read: a caller in your own rules, else `menisk` when
 * this PATH finds it, else the program where the install put it, which the shell expands. Asked for only where a
 * reason is written, since it searches the PATH.
 */
export const callerOf = ({ caller }: MachineRules) =>
  caller ?? queuedCaller(Bun.which(MENISK) ? MENISK : PROGRAM);

/** Where the rules of this machine are written. */
export const rulesFile = () => meniskFile("rules.json");

/** Read once by each command that needs them. A wrong file throws a `RulesFileError`, which names it and its fault. */
export const machineRules = (file = rulesFile()): Promise<MachineRules> => readRules(file);

/**
 * What the hook says of a wrong file. `menisk run` starts no job on rules it cannot read, so no agent is told to queue a
 * command that could then never run: every command passes, as whenever Menisk is in doubt.
 */
export const UNTOLD_BY_WRONG_RULES =
  "rules.json is wrong, so no command is told to queue: menisk status says where";
