#!/usr/bin/env -S bun --no-env-file --config=/dev/null
// Run from the sources. Without these two flags, bun would load the .env and the bunfig.toml of the
// folder it is called from, and a job would get variables its caller never set. The compiled
// program has the same two, in the `build` script of package.json.
//
// It imports nothing itself, and each command loads its own code only: `menisk hook` runs before
// every Bash command of every agent.

/** A command gives its exit code. */
type Command = (args: string[]) => number | Promise<number>;

const printed =
  (text: (args: string[]) => string | Promise<string>): Command =>
  async (args) => {
    console.log(await text(args));
    return 0;
  };

type Load = () => Promise<Command>;
const help: Load = async () => printed((await import("./help.ts")).help);

const COMMANDS: Record<string, Load> = {
  run: async () => (await import("./run.ts")).run,
  // What `menisk run` starts to lead the session of a command: not for people, so not in the help.
  __guard: async () => (await import("./guard.ts")).guard,
  status: async () => printed((await import("./status.ts")).status),
  history: async () => printed((await import("./history.ts")).history),
  explain: async () => printed((await import("./explain.ts")).explain),
  tokens: async () => printed((await import("./tokens.ts")).tokens),
  hook: async () => (await import("./hook.ts")).hook,
  install: async () => printed((await import("./install.ts")).install),
  update: async () => (await import("./update.ts")).update,
  uninstall: async () => printed((await import("./uninstall.ts")).uninstall),
  "--version": async () => printed(async () => (await import("./version.ts")).programVersion()),
  help,
  "--help": help,
};

const [name = "help", ...args] = process.argv.slice(2);
const load = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
try {
  const command = await (load ?? help)();
  const code = await command(args);
  process.exitCode = load ? code : 2;
} catch (error) {
  const { isForThePerson } = await import("./for-the-person.ts");
  if (!isForThePerson(error)) throw error;
  console.error(`menisk: ${error.message}`);
  process.exitCode = 2;
}

// A module, for its top-level await.
export {};
