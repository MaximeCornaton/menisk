import { namesOnlyFiles } from "./command-line.ts";
import { ANY_COMMAND, DEFAULT_RULES } from "./default-rules.ts";
import type { Rule, Where } from "./rule.ts";

/** The first rule that applies: those of the machine, then what any repository has. */
export function ruleFor(
  command: readonly string[],
  machineRules: readonly Rule[],
  where: Where,
): Rule {
  const rules = [...machineRules, ...DEFAULT_RULES];
  return rules.find((rule) => applies(rule, command, where)) ?? ANY_COMMAND;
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
