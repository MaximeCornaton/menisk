import { system } from "../adapters/system.ts";
import { GUARD_EXIT_CODES } from "../domain/exit-codes.ts";
import { Exit } from "../domain/exits.ts";
import { splitCommand } from "./arguments.ts";

/**
 * `menisk __guard <protocol> -- <command...>`: the process that `menisk run` starts to lead the session of its
 * command. It ends with the status of its command, whatever that was, and never by a signal it gave itself.
 */
export async function guard(args: string[]): Promise<number> {
  const { options, command } = splitCommand(args);
  const run = system.containers.guard;
  if (!run) return GUARD_EXIT_CODES.noGuard;
  process.exit(Exit.guard.exit(await run(Number(options[0]), command)).status);
}
