// Every command of the program, each a loader that imports its own code only when it is called, so that nothing
// here runs by itself and `menisk hook`, which runs before every Bash command of every agent, loads one command.
// Which of them may make the queue is a fact of this list, held by tests/cli/commands.test.ts.

import { EXIT_CODES } from "../domain/exit-codes.ts";
import type { Report } from "./terminal/blocks.ts";

/** A command gives its exit code. */
export type Command = (args: string[]) => number | Promise<number>;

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
  (report: (args: string[], terminal: Terminal) => Report | Promise<Report>): Command =>
  async (args) => {
    const terminal = await terminalFor(args);
    console.log(terminal.print(await report(args, terminal)));
    return EXIT_CODES.passed;
  };

export type Load = () => Promise<Command>;
/** What an unknown command, and no command, run. */
export const help: Load = async () => printed((await import("./help.ts")).help);

export const COMMANDS: Record<string, Load> = {
  run: async () => (await import("./run.ts")).run,
  // What `menisk run` starts to lead the session of a command: not for people, so not in the help.
  __guard: async () => (await import("./guard.ts")).guard,
  status: async () => {
    const { status } = await import("./status.ts");
    return async (args) => status(args, await terminalFor(args));
  },
  history: async () => printed((await import("./history.ts")).history),
  explain: async () => printed((await import("./explain.ts")).explain),
  tokens: async () => printed((await import("./tokens.ts")).tokens),
  hook: async () => (await import("./hook.ts")).hook,
  install: async () => {
    const { install } = await import("./install.ts");
    return printed((args) => install(args));
  },
  update: async () => {
    const { update } = await import("./update.ts");
    return async (args) => update(args, await terminalFor(args));
  },
  uninstall: async () => {
    const { uninstall } = await import("./uninstall.ts");
    return printed((args) => uninstall(args));
  },
  "--version": async () => printed((await import("./version.ts")).programVersion),
  help,
  "--help": help,
};
