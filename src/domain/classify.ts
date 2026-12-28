import { type NormalLine, namesOnlyFiles } from "./command-line.ts";
import { ANY_COMMAND, DEFAULT_RULES } from "./default-rules.ts";
import { type BuiltInRule, type ChosenRule, type Rule, refusesMore, type Where } from "./rule.ts";

/**
 * The rule of a line, which has two readings: as written, and the command behind its wrappers. The rule of the command
 * is the first that applies to it, those of the machine then what any repository has, which never reads a wrapper. A
 * rule of the machine that applies to the line as written and not to the command speaks of the wrapper: the first such
 * one comes before the rule of the command, unless that one refuses more. So neither reading lifts a refusal.
 */
export function ruleFor(
  { raw, words }: NormalLine,
  machineRules: readonly Rule[],
  where: Where,
): ChosenRule {
  const rules: readonly BuiltInRule[] = [...machineRules, ...DEFAULT_RULES];
  const ofCommand = rules.find((rule) => applies(rule, words, where)) ?? ANY_COMMAND;
  const ofWrapper = machineRules.find(
    (rule) => applies(rule, raw, where) && !applies(rule, words, where),
  );
  return ofWrapper && !refusesMore(ofCommand, ofWrapper)
    ? { rule: ofWrapper, ofWrapper: true }
    : { rule: ofCommand, ofWrapper: false };
}

function applies(
  rule: BuiltInRule,
  command: readonly string[],
  { place, repository, folder }: Where,
): boolean {
  const line = command.join(" ");
  const found = rule.match.exec(line);
  if (!found) return false;
  const { onlyFiles } = rule;
  const after = found.index + found[0].length;
  return (
    (!onlyFiles || namesOnlyFiles(command, after, onlyFiles, (path) => place.isFolder(path))) &&
    (!rule.repositoryHas || place.repositoryHas(rule.repositoryHas)) &&
    (!rule.folder || (repository !== undefined && rule.folder.test(folder))) &&
    (!rule.onlyWhen || rule.onlyWhen(line, place))
  );
}
