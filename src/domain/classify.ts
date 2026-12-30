import { areNamedFiles, type NormalLine, targetsAfter } from "./command-line.ts";
import { ANY_COMMAND, DEFAULT_RULES } from "./default-rules.ts";
import { type ChosenRule, type Rule, refusesMore, type Where } from "./rule.ts";
import { asRulesRead } from "./tool-reading.ts";

/**
 * The rule of a line, which has two readings: as written, and the command behind its wrappers. The rule of the command
 * is the first that applies to it, those of the machine then what any repository has, which never reads a wrapper and
 * reads the command as `asRulesRead` writes it, past what its runners were given. A
 * rule of the machine that applies to the line as written and not to the command speaks of the wrapper: the first such
 * one comes before the rule of the command, unless that one refuses more. So neither reading lifts a refusal.
 */
export function ruleFor(
  { raw, words }: NormalLine,
  machineRules: readonly Rule[],
  where: Where,
): ChosenRule {
  const written = words.join(" ");
  const read = asRulesRead(written);
  const ofCommand =
    machineRules.find((rule) => applies(rule, words, written, where)) ??
    DEFAULT_RULES.find((rule) => applies(rule, words, read, where)) ??
    ANY_COMMAND;
  const asWritten = raw.join(" ");
  const ofWrapper = machineRules.find(
    (rule) => applies(rule, raw, asWritten, where) && !applies(rule, words, written, where),
  );
  return ofWrapper && !refusesMore(ofCommand, ofWrapper)
    ? { rule: ofWrapper, ofWrapper: true }
    : { rule: ofCommand, ofWrapper: false };
}

function applies(
  rule: Rule,
  command: readonly string[],
  line: string,
  { place, repository, folder }: Where,
): boolean {
  const found = rule.match.exec(line, command);
  if (!found) return false;
  const { onlyFiles } = rule;
  const targets = () => found.targets ?? targetsAfter(command, found.index + found[0].length);
  return (
    (!onlyFiles || areNamedFiles(targets(), onlyFiles, (path) => place.isFolder(path))) &&
    (!rule.repositoryHas || place.repositoryHas(rule.repositoryHas)) &&
    (!rule.folder || (repository !== undefined && rule.folder.test(folder)))
  );
}
