import { type NormalLine, namesOnlyFiles } from "./command-line.ts";
import { ANY_COMMAND, DEFAULT_RULES } from "./default-rules.ts";
import type { ChosenRule, Rule, Where } from "./rule.ts";

/**
 * The rule of a line, which has two readings: as written, and the command behind its wrappers. A rule of the machine
 * that applies to the line as written and not to the command speaks of the wrapper: the first such one wins. Otherwise
 * the first rule that applies to the command, those of the machine then what any repository has, which never reads a
 * wrapper.
 */
export function ruleFor(
  { raw, words }: NormalLine,
  machineRules: readonly Rule[],
  where: Where,
): ChosenRule {
  const ofWrapper = machineRules.find(
    (rule) => applies(rule, raw, where) && !applies(rule, words, where),
  );
  if (ofWrapper) return { rule: ofWrapper, ofWrapper: true };
  const rules = [...machineRules, ...DEFAULT_RULES];
  const rule = rules.find((rule) => applies(rule, words, where)) ?? ANY_COMMAND;
  return { rule, ofWrapper: false };
}

function applies(
  rule: Rule,
  command: readonly string[],
  { place, repository, folder }: Where,
): boolean {
  const found = rule.match.exec(command.join(" "));
  if (!found) return false;
  const { onlyFiles } = rule;
  const after = found.index + found[0].length;
  return (
    (!onlyFiles || namesOnlyFiles(command, after, onlyFiles, (path) => place.isFolder(path))) &&
    (!rule.repositoryHas || place.repositoryHas(rule.repositoryHas)) &&
    (!rule.folder || (repository !== undefined && rule.folder.test(folder)))
  );
}
