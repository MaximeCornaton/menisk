import { system } from "../adapters/system.ts";
import { Exit, type GuardEnding } from "../domain/exits.ts";
import { splitCommand } from "./arguments.ts";
import { endWith } from "./end-with.ts";

/**
 * `menisk __guard <protocol> -- <command...>`: the process that `menisk run` starts to lead the session of its
 * command. It ends with the status of its command, whatever that was, and never by a signal it gave itself. It ends
 * the process itself, because its handlers and its socket keep it alive: only a system with no guard gets as far as
 * the conversion of the entry.
 */
export async function guard(args: string[]): Promise<GuardEnding> {
  const { options, command } = splitCommand(args);
  const run = system.containers.guard;
  if (!run) return "noGuard";
  return endWith(Exit.guard.exit(await run(Number(options[0]), command)));
}
