// Every command of the program, each a loader that imports its own code only when it is called, so that nothing
// here runs by itself and `menisk hook`, which runs before every Bash command of every agent, loads one command.
// Which of them may make the queue is a fact of this list, held by tests/cli/commands.test.ts.

import { type Ending, type Escapes, Exit, type Exits, type RunEnding } from "../domain/exits.ts";
import { ownWords } from "./own-words.ts";
import type { Report } from "./terminal/blocks.ts";

/** A command, once the table of its protocol has made its `Exit` of the ending it gave. */
export type Command = (args: string[]) => Promise<Exit>;

/** What loads a command that ends with a name of a table, or with the status of a program it ran. */
type Loader<Name extends string> = () => Promise<
  (args: string[]) => Ending<Name> | Promise<Ending<Name>>
>;
/** The names of the table a converter reads. */
type NamesOf<Converter> = Converter extends Exits<infer Name> ? Name : never;
/** The protocols a command can speak: the converters of `Exit`, so a fourth one is a protocol of its own. */
type Protocol = Exclude<keyof typeof Exit, "prototype">;
/** The loader each protocol takes: its table is the one of its converter. */
type Loaders = { [P in Protocol]: Loader<NamesOf<(typeof Exit)[P]>> };

/**
 * A command of the registry: how to load it, already closed over the table of its protocol, and how an error that
 * escapes it ends. Made only by `entry.run`, `entry.hook` and `entry.guard`: no table that is not one of the
 * converters of `Exit` can reach main, and no command is of two protocols.
 */
class Entry {
  declare protected readonly brand: never;
  private constructor(
    readonly load: () => Promise<Command>,
    readonly escapes: Escapes,
  ) {
    Object.freeze(this);
  }

  private static close<Name extends string>(exits: Exits<Name>, load: Loader<Name>): Entry {
    return new Entry(async () => {
      const run = await load();
      return async (args) => exits.exit(await run(args));
    }, exits);
  }

  /** One maker per protocol: a new converter of `Exit` is a missing key here until it has one. */
  static readonly making: { [P in Protocol]: (load: Loaders[P]) => Entry } = Object.freeze({
    run: (load) => Entry.close(Exit.run, load),
    guard: (load) => Entry.close(Exit.guard, load),
    hook: (load) => Entry.close(Exit.hook, load),
  });

  // The class is frozen too: its makers cannot be swapped by `Object.assign`.
  static {
    Object.freeze(Entry);
  }
}

export type { Entry };

/** The one way to make an entry of the registry: `entry.run(load)`, `entry.hook(load)` or `entry.guard(load)`. */
export const entry = Entry.making;

/** Where the output goes, read once, for the commands that print for a person or a pipe. */
async function terminalFor(args: string[]) {
  const { homedir } = await import("node:os");
  const { terminalOf } = await import("./terminal/terminal.ts");
  const { LC_ALL, LC_CTYPE, LANG, TERM, NO_COLOR } = process.env;
  return terminalOf({
    tty: process.stdout.isTTY === true,
    columns: process.stdout.columns,
    plain: Boolean(NO_COLOR) || TERM === "dumb",
    unicode: /utf-?8/i.test(LC_ALL || LC_CTYPE || LANG || ""),
    json: ownWords(args).includes("--json"),
    home: homedir(),
    interactive:
      process.stdout.isTTY === true &&
      process.stdin.isTTY === true &&
      Boolean(process.stdout.columns) &&
      Boolean(process.stdout.rows) &&
      TERM !== "dumb",
  });
}

type Terminal = Awaited<ReturnType<typeof terminalFor>>;

const printed =
  (report: (args: string[], terminal: Terminal) => Report | Promise<Report>) =>
  async (args: string[]): Promise<RunEnding> => {
    const terminal = await terminalFor(args);
    const text = terminal.print(await report(args, terminal));
    const { answer } = await import("./answer.ts");
    await answer(text);
    return "passed";
  };

/** What no command runs, and `menisk help`. */
export const help = entry.run(async () => printed((await import("./help.ts")).help));

/** The words that ask a command what it does. */
const HELP_WORDS = ["--help", "-h"];

/** The help of one command, which runs nothing of it. */
const helpOf = (name: string) =>
  entry.run(async () => {
    const { commandHelp } = await import("./help.ts");
    return printed(() => commandHelp(name));
  });

/**
 * What a command line runs: the command of that name, or its help when the word right after the name asks for it
 * (further on it may be a word of a command to run, with the `--` forgotten); undefined when there is no such
 * command. The guard is not for people: it has no help.
 */
export function entryOf(name: string, args: string[]): Entry | undefined {
  const known = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
  if (!known || name === "__guard") return known;
  return HELP_WORDS.includes(args[0] ?? "") ? helpOf(name) : known;
}

export const COMMANDS: Record<string, Entry> = {
  run: entry.run(async () => (await import("./run.ts")).run),
  // What `menisk run` starts to lead the session of a command: not for people, so not in the help.
  __guard: entry.guard(async () => (await import("./guard.ts")).guard),
  status: entry.run(async () => {
    const { status } = await import("./status.ts");
    const { lookForHolder } = await import("../app/memory-holder.ts");
    return async (args) => status(args, await terminalFor(args), lookForHolder);
  }),
  mode: entry.run(async () => {
    const { mode } = await import("./mode.ts");
    return printed((args, terminal) => mode(args, terminal.person));
  }),
  history: entry.run(async () => printed((await import("./history.ts")).history)),
  explain: entry.run(async () => printed((await import("./explain.ts")).explain)),
  tokens: entry.run(async () => printed((await import("./tokens.ts")).tokens)),
  hook: entry.hook(async () => (await import("./hook.ts")).hook),
  install: entry.run(async () => {
    const { install } = await import("./install.ts");
    return printed((args) => install(args));
  }),
  update: entry.run(async () => {
    const { update } = await import("./update.ts");
    return async (args) => update(args, await terminalFor(args));
  }),
  uninstall: entry.run(async () => {
    const { uninstall } = await import("./uninstall.ts");
    return printed((args) => uninstall(args));
  }),
  "--version": entry.run(async () => printed((await import("./version.ts")).programVersion)),
  help,
  "--help": help,
  "-h": help,
};
