import { CONFIG_OPTION, MOVES } from "./command-line.ts";
import { isObject, parseJson } from "./json.ts";
import type { Place } from "./rule.ts";
import { nameOf } from "./words.ts";

/** The linters that read the text of the files, and not their types unless they are asked to. */
export const QUICK_LINTERS = ["biome", "oxlint"] as const;

/** The files where oxlint looks for its configuration when none is named. */
const OXLINT_CONFIGS = [".oxlintrc.json", ".oxlintrc.jsonc", "oxlint.config.ts"];
/** What asks oxlint for types, on its line then in its configuration, where one set to `false` counts as asking. */
const TYPES_ON_LINE = /^--type-(?:aware|check)$/;
const TYPES_IN_CONFIG = /\btype(?:Aware|Check)\b/;
/** What takes the linter to a folder whose files are not those read here. */
const ELSEWHERE = new RegExp(`${MOVES.source}|^(?:cd|-F|--filter(?:=.*)?)$`);

/**
 * Whether the linter of this line loads no types, as far as its words, the script of that name in the repository and
 * its configuration say. `quick` is how one of them starts alone on a line: the script of that name must do so too. What
 * a configuration takes from another file is not followed.
 */
export function readsTextOnly(line: string, place: Place, quick: RegExp): boolean {
  const linter = line.split(" ").map(programOf).find(isQuickLinter);
  const script = linter && scriptOf(linter, place);
  if (script !== undefined && !quick.test(script)) return false;
  if (linter !== "oxlint") return true;
  const words = `${line} ${script ?? ""}`.split(" ");
  if (words.some((word) => TYPES_ON_LINE.test(word) || ELSEWHERE.test(word))) return false;
  const named = words.flatMap((word, at) => configOf(word, words[at + 1]));
  return !(named.length > 0 ? named : OXLINT_CONFIGS).some((file) =>
    TYPES_IN_CONFIG.test(place.nearestText(file) ?? ""),
  );
}

/** `oxlint` for `node_modules/.bin/oxlint` and `oxlint@latest`. */
const programOf = (word: string): string => nameOf(word).split("@")[0] ?? "";
const isQuickLinter = (name: string): boolean => QUICK_LINTERS.some((linter) => linter === name);

/** The configuration that a word names, alone (`--config=a.json`) or with the next one (`-c a.json`). */
function configOf(word: string, next: string | undefined): string[] {
  if (CONFIG_OPTION.test(word)) return next === undefined ? [] : [next];
  const [option = "", ...value] = word.split("=");
  return CONFIG_OPTION.test(option) ? [value.join("=")] : [];
}

/** The script that a repository declares under this name, which a package manager runs before the program. */
function scriptOf(name: string, place: Place): string | undefined {
  try {
    const manifest = parseJson(place.nearestText("package.json") ?? "{}");
    const scripts = isObject(manifest) && manifest.scripts;
    const script = isObject(scripts) ? scripts[name] : undefined;
    return typeof script === "string" ? script : undefined;
  } catch {
    return undefined;
  }
}
