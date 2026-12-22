#!/usr/bin/env -S bun --no-env-file --config=/dev/null
// Run from the sources. Without these two flags, bun would load the .env and the bunfig.toml of the
// folder it is called from, and a job would get variables its caller never set. The compiled
// program has the same two, in the `build` script of package.json.
//
// It imports nothing itself, and each command loads its own code only: `menisk hook` runs before
// every Bash command of every agent. The one exception is the writer of the terminal, read after any command for
// the one fact the exit needs; measured in the compiled program, loading it costs 0.2 ms.

import type { Report } from "./terminal/blocks.ts";

/** A command gives its exit code. */
type Command = (args: string[]) => number | Promise<number>;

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
    jsonAsked: own.includes("--json"),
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
    return 0;
  };

type Load = () => Promise<Command>;
const help: Load = async () => printed((await import("./help.ts")).help);

const COMMANDS: Record<string, Load> = {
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

/** The code of a command that failed, or that does not exist, and of one that crashed on a bug. */
const FAILED = 2;
const CRASHED = 1;

const [name = "help", ...args] = process.argv.slice(2);
const load = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
/**
 * What the command gave, or what it threw: the program ends in one place, from either, and the code of an error is
 * decided here, once: a message for the person is a failure, anything else is a bug that crashes.
 */
const outcome = await (async () => {
  try {
    const command = await (load ?? help)();
    const code = await command(args);
    return { code: load ? code : FAILED };
  } catch (error) {
    const { isForThePerson } = await import("./for-the-person.ts");
    return isForThePerson(error) ? { code: FAILED, said: error } : { code: CRASHED, bug: error };
  }
})();

// A terminal that stopped taking output holds the process by a write nothing cancels, and anything written to it
// now would hold it too, a message included: the program ends at once, whatever the command did, with the code it
// has. This is decided before anything is said.
const { terminalStalled } = await import("./terminal/writer.ts");
if (terminalStalled()) process.exit(outcome.code);

// A bug is said with its stack, as an uncaught error is, and ends with the one code of a crash.
if ("bug" in outcome) console.error(outcome.bug);
if ("said" in outcome) {
  const { forAgent } = await import("./terminal/terminal.ts");
  console.error(`menisk: ${forAgent(outcome.said.message)}`);
}
process.exitCode = outcome.code;
