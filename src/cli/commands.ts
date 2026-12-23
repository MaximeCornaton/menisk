// Every command of the program, each a loader that imports its own code only when it is called, so that nothing
// here runs by itself and `menisk hook`, which runs before every Bash command of every agent, loads one command.
// Which of them may make the queue is a fact of this list, held by tests/cli/commands.test.ts.

import { type Ending, type Escapes, Exit, type Exits, type RunEnding } from "../domain/exits.ts";
import type { Report } from "./terminal/blocks.ts";

/** A command, once the table of its protocol has made its `Exit` of the ending it gave. */
export type Command = (args: string[]) => Promise<Exit>;

/** The names a converter knows. */
type NamesOf<Converter> = Converter extends Exits<infer Name> ? Name : never;
/** What loads a command that ends in the protocol of `Converter`: a name of its table, or a status passed through. */
type Loader<Converter extends Escapes> = () => Promise<
  (args: string[]) => Ending<NamesOf<Converter>> | Promise<Ending<NamesOf<Converter>>>
>;
/** The protocols a command can speak, each with the loader it takes: its table is read from `Exit[protocol]`. */
type Loaders = {
  run: Loader<typeof Exit.run>;
  guard: Loader<typeof Exit.guard>;
  hook: Loader<typeof Exit.hook>;
};
type Protocol = keyof Loaders;

/**
 * A command of the registry: how to load it, already closed over the table of its protocol, and how an error that
 * escapes it ends. Made only by `entry`, so no table that is not one of the three of `Exit` can reach main.
 */
class Entry {
  declare protected readonly brand: never;
  private constructor(
    readonly load: () => Promise<Command>,
    readonly escapes: Escapes,
  ) {}

  private static close<Name extends string>(
    exits: Exits<Name>,
    load: () => Promise<(args: string[]) => Ending<Name> | Promise<Ending<Name>>>,
  ): Entry {
    return new Entry(async () => {
      const run = await load();
      return async (args) => exits.exit(await run(args));
    }, exits);
  }

  private static readonly CLOSERS: { [P in Protocol]: (load: Loaders[P]) => Entry } = {
    run: (load) => Entry.close(Exit.run, load),
    guard: (load) => Entry.close(Exit.guard, load),
    hook: (load) => Entry.close(Exit.hook, load),
  };

  static of<P extends Protocol>(protocol: P, load: Loaders[P]): Entry {
    return Entry.CLOSERS[protocol](load);
  }
}

export type { Entry };

/** The one way to make an entry of the registry: the protocol the command speaks, by name, and its loader. */
export const entry = Entry.of;

/** Where the output goes, read once, for the commands that print for a person or a pipe. */
async function terminalFor(args: string[]) {
  const { homedir } = await import("node:os");
  const { terminalOf } = await import("./terminal/terminal.ts");
  const { LC_ALL, LC_CTYPE, LANG, TERM, NO_COLOR } = process.env;
  // After "--" come the words of another command, which may hold a --json of its own.
  const own = args.includes("--") ? args.slice(0, args.indexOf("--")) : args;
  return terminalOf({
    tty: process.stdout.isTTY === true,
    columns: process.stdout.columns,
    plain: Boolean(NO_COLOR) || TERM === "dumb",
    unicode: /utf-?8/i.test(LC_ALL || LC_CTYPE || LANG || ""),
    json: own.includes("--json"),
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
    console.log(terminal.print(await report(args, terminal)));
    return "passed";
  };

/** What an unknown command, and no command, run. */
export const help = entry("run", async () => printed((await import("./help.ts")).help));

export const COMMANDS: Record<string, Entry> = {
  run: entry("run", async () => (await import("./run.ts")).run),
  // What `menisk run` starts to lead the session of a command: not for people, so not in the help.
  __guard: entry("guard", async () => (await import("./guard.ts")).guard),
  status: entry("run", async () => {
    const { status } = await import("./status.ts");
    return async (args) => status(args, await terminalFor(args));
  }),
  history: entry("run", async () => printed((await import("./history.ts")).history)),
  explain: entry("run", async () => printed((await import("./explain.ts")).explain)),
  tokens: entry("run", async () => printed((await import("./tokens.ts")).tokens)),
  hook: entry("hook", async () => (await import("./hook.ts")).hook),
  install: entry("run", async () => {
    const { install } = await import("./install.ts");
    return printed((args) => install(args));
  }),
  update: entry("run", async () => {
    const { update } = await import("./update.ts");
    return async (args) => update(args, await terminalFor(args));
  }),
  uninstall: entry("run", async () => {
    const { uninstall } = await import("./uninstall.ts");
    return printed((args) => uninstall(args));
  }),
  "--version": entry("run", async () => printed((await import("./version.ts")).programVersion)),
  help,
  "--help": help,
};
