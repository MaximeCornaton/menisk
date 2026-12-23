#!/usr/bin/env -S bun --no-env-file --config=/dev/null
// Run from the sources. Without these two flags, bun would load the .env and the bunfig.toml of the
// folder it is called from, and a job would get variables its caller never set. The compiled
// program has the same two, in the `build` script of package.json.
//
// It imports only the list of the commands and the table of exit codes, which load nothing themselves, and each command loads its own code only: `menisk hook` runs before
// every Bash command of every agent. The one exception is the writer of the terminal, read after any command for
// the one fact the exit needs; measured in the compiled program, loading it costs 0.2 ms.

import { EXIT_CODES } from "../domain/exit-codes.ts";
import { COMMANDS, help } from "./commands.ts";

/** The code of a command that failed, or that does not exist, and of one that crashed on a bug. */
const { refused: FAILED, lost: CRASHED } = EXIT_CODES;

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
