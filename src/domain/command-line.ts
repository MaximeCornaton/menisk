import { isTool, readTool } from "./tool-reading.ts";
import { isShellLine, nameOf } from "./words.ts";
import { type Span, wrapperOf, XARGS_TARGETS } from "./wrappers.ts";

const SHELLS = new Set(["sh", "bash", "zsh", "dash", "ksh", "fish"]);
/** More wrappers than any line nests: past them the line is one that cannot be placed, and reading it costs its length. */
export const DEEPEST_WRAPPERS = 16;
const MOVES = /^(-C|--(cwd|dir|prefix)(=|$))/;
/** An absolute path, one of a home, or one that goes up: alone, after `=`, or glued to `-p`. */
const LEADS_OUTSIDE = /(^(-\w)?|=)[/~]|(^(-\w)?|[/=])\.\.(\/|$)/;
const CONFIG_FILE = /\.config(\.|$)/;
/** The option of a checker or a test runner whose value is its configuration, whatever the name of the file. */
const CONFIG_OPTION = /^(?:-c|--config)$/;
/** What the shell has yet to spread over many files, or none: it names no file. */
const SPREADS = /[*{]/;

/**
 * The one reading of a command line, built once at each entry (the hook, run, explain): the command behind the wrappers
 * (`nice`, `env`, `xargs`...) that every rule, key and check reads, and the line as it was written, which is what runs.
 * Value object with a factory: `of` is the only way to make one.
 */
export class NormalLine {
  private constructor(
    /** What the agent wrote, or what run received. It is what runs and what a refusal prints. */
    readonly raw: readonly string[],
    /** The command behind the wrappers, without the variables they gave it. */
    readonly words: readonly string[],
    /** The `NAME=value` words the wrappers gave the command, as written, in order. */
    readonly assignments: readonly string[],
    /** The indexes in `raw` of the arguments that give a variable; one inside a word, as in `env -S`, is none. */
    readonly assigned: ReadonlySet<number>,
    /** The indexes in `raw` of the arguments of the command; none when they are inside a word, as in `env -S 'npx jest'`. */
    readonly span: Span | undefined,
    /**
     * What the wrappers were given for themselves: their options and variables, without their programs. A command
     * inside a word, as in `env -S '/opt/bin/uv run pytest'`, is held there whole, its program included.
     */
    readonly wrapping: readonly string[],
    /** A wrapper picks what the command runs in, as `uv run` does: it is then not the command its words are alone. */
    readonly otherCommand: boolean,
  ) {}

  /** Applies the wrappers, `DEEPEST_WRAPPERS` at most, until none can place its command. */
  static of(raw: readonly string[]): NormalLine {
    let words = raw;
    let assignments: readonly string[] = [];
    const assigned = new Set<number>();
    let span: Span | undefined = { from: 1, to: raw.length };
    let wrapping: readonly string[] = [];
    let otherCommand = false;
    for (let depth = 0; ; depth++) {
      const inner = depth < DEEPEST_WRAPPERS ? wrapperOf(words)?.(words) : undefined;
      if (!inner) {
        return new NormalLine(raw, words, assignments, assigned, span, wrapping, otherCommand);
      }
      otherCommand ||= inner.otherCommand === true;
      // Up to the program of the command, or all of it when the command is inside a word.
      wrapping = [...wrapping, ...words.slice(1, inner.span && inner.span.from - 1)];
      assignments = [...assignments, ...inner.assignments];
      if (span && inner.assignedAt !== undefined) {
        for (let place = 1; place <= inner.assignments.length; place++) {
          assigned.add(placeInRaw(span, inner.assignedAt + place) - 1);
        }
      }
      span = span &&
        inner.span && {
          from: placeInRaw(span, inner.span.from),
          to: placeInRaw(span, inner.span.to),
        };
      words = inner.words;
    }
  }
}

/**
 * A place in the words of a command, told in the words of the line as it was written: the command stands there as its
 * `span` says, and what its wrapper made up (the files `xargs` reads) stands at the end of its arguments.
 */
export const placeInRaw = (span: Span, place: number): number =>
  Math.min(span.from - 1 + place, span.to);

/** Whether its wrapper decides what the command is given, as `xargs` does: the line is then like no other. */
export const isFedByWrapper = ({ words }: NormalLine): boolean => words.includes(XARGS_TARGETS);

/**
 * What the command does is all in its words and in the files of its repository: started without a shell, it stays where
 * it is started. A variable it is given may take it elsewhere. A word with a space is a line for a shell, unless a tool
 * of the table takes it as its own, and an option that starts with a slash is no path.
 */
export function staysHere({ words, assignments }: NormalLine): boolean {
  const read = readTool(words);
  const asShell = !read || read.tool.shellLines === true;
  const leads = (word: string, at: number) =>
    at > 0 && leadsElsewhere(read?.slashed.has(at) ? word.slice(1) : word);
  return !(
    (asShell && (throughShell(words) || [...words.slice(1), ...assignments].some(isShellLine))) ||
    words.some(leads) ||
    assignments.some(leadsElsewhere)
  );
}

/** No option of the wrappers names a place outside, as `uv run --with-requirements ../a.txt` does. */
export const wrappersStayHere = ({ wrapping }: NormalLine): boolean =>
  !wrapping.some(leadsElsewhere);

/** A program Menisk knows (`tools.ts`), and a command that stays here. */
export function isDirect(line: NormalLine): boolean {
  return isTool(line.words[0] ?? "") && staysHere(line);
}

/**
 * The words that start `after` this place of the line and may be files, as far as a rule that is an expression tells:
 * none through a shell, whose program the words do not show, or with an option that adds files by their extension.
 */
export function targetsAfter(command: readonly string[], after: number): readonly string[] {
  if (throughShell(command) || command.some((word) => word.startsWith("--ext"))) return [];
  let end = 0;
  return command.filter((word, place) => {
    const start = end;
    end += word.length + 1;
    const isConfig = CONFIG_FILE.test(word) || CONFIG_OPTION.test(command[place - 1] ?? "");
    return start >= after && !word.startsWith("-") && !isConfig;
  });
}

/**
 * Whether these words are named files, at least one of them matching `file`. A word the shell has yet to compute (`$f`)
 * is not known to be one.
 */
export function areNamedFiles(
  targets: readonly string[],
  file: RegExp,
  isFolder: (path: string) => boolean,
): boolean {
  return (
    targets.some((target) => file.test(target)) &&
    !targets.some((target) => SPREADS.test(target) || isFolder(target))
  );
}

/** A shell reads its arguments as a program of its own, which the words do not show. */
function throughShell(command: readonly string[]): boolean {
  return command.some((word) => SHELLS.has(nameOf(word)));
}

function leadsElsewhere(word: string): boolean {
  return MOVES.test(word) || LEADS_OUTSIDE.test(word);
}
