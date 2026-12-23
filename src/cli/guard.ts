import { jobContainers } from "../adapters/containers.ts";
import { NoAnswer } from "../adapters/no-answer.ts";
import type { Containers } from "../domain/container.ts";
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
  let containers: Containers;
  try {
    containers = jobContainers.ofThisSystem();
  } catch (error) {
    // A system with no container has no guard to be.
    if (error instanceof NoAnswer) return "noGuard";
    throw error;
  }
  return endWith(Exit.guard.exit(await containers.guard(Number(options[0]), command)));
}
