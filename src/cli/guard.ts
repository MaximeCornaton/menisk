import { system } from "../adapters/system.ts";
import { splitCommand } from "./arguments.ts";

const NO_GUARD = 2;

/**
 * `menisk __guard <protocol> -- <command...>`: the process that `menisk run` starts to lead the session of its
 * command. It ends with the status of its command, whatever that was, and never by a signal it gave itself.
 */
export async function guard(args: string[]): Promise<number> {
  const { options, command } = splitCommand(args);
  const run = system.containers?.guard;
  if (!run) return NO_GUARD;
  process.exit(await run(Number(options[0]), command));
}
