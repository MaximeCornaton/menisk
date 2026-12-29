#!/usr/bin/env -S bun --no-env-file --config=/dev/null
// Run from the sources. Without these two flags, bun would load the .env and the bunfig.toml of the
// folder it is called from, and a job would get variables its caller never set. The compiled
// program has the same two, in the `build` script of package.json.
//
// It imports only the list of the commands, the converters of an ending and the one module that ends the process, which
// load nothing of a command, and each command loads its own code only: `menisk hook` runs before every Bash command of
// every agent. The one exception is the writer of the terminal, read after any command for the one fact the exit needs;
// measured in the compiled program, loading it costs 0.2 ms.

import { Exit } from "../domain/exits.ts";
import { entryOf } from "./commands.ts";
import { endWith, setExitStatus } from "./end-with.ts";

const [name = "help", ...args] = process.argv.slice(2);
const known = entryOf(name, args);
/** The one way out of a message, loaded only when there is one to say. */
const messages = () => import("./messages.ts");
/**
 * What the command gave, or what it threw: the program ends in one place, from either. An error ends as its command's
 * own protocol says (`escapes`): a message for the person is its `told`, anything else is a bug and is its `crashed`.
 * A lost folder is neither: it is said as a command that could not be started, with the ending of one.
 */
const outcome = await (async () => {
  if (!known) {
    return {
      exit: Exit.run.told,
      said: new Error(`unknown command ${name}: menisk --help lists the commands`),
    };
  }
  const { load, escapes } = known;
  try {
    const command = await load();
    return { exit: await command(args) };
  } catch (error) {
    const { LostFolder } = await import("../adapters/folder.ts");
    if (error instanceof LostFolder) {
      return { exit: Exit.run.exit(error.ending), said: error };
    }
    const { isForThePerson, isOfTheCommandLine } = await import("./for-the-person.ts");
    if (!isForThePerson(error)) return { exit: escapes.crashed, bug: error };
    const said = isOfTheCommandLine(error)
      ? new Error(`${error.message} (see menisk ${name} --help)`)
      : error;
    return { exit: escapes.told, said };
  }
})();

// A terminal that stopped taking output holds the process by a write nothing cancels, and anything written to it
// now would hold it too, a message included: the program ends at once, whatever the command did, with the status it
// has. This is decided before anything is said.
const { terminalStalled } = await import("./terminal/writer.ts");
if (terminalStalled()) endWith(outcome.exit);

// Before anything is said: a message may wait for its reader, and a signal then ends the program with this status.
setExitStatus(outcome.exit);
// A bug is said with its stack, as an uncaught error is, and ends with the one code of a crash.
if ("bug" in outcome) await (await messages()).sayBug(outcome.bug);
if ("said" in outcome) await (await messages()).say(outcome.said.message);
