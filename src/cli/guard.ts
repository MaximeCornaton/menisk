import { jobContainers } from "../adapters/containers.ts";
import { NoAnswer } from "../adapters/no-answer.ts";
import type { Containers } from "../domain/container.ts";
import { splitCommand } from "./arguments.ts";

const NO_GUARD = 2;

/**
 * `menisk __guard <protocol> -- <command...>`: the process that `menisk run` starts to lead the session of its
 * command. It ends with the status of its command, whatever that was, and never by a signal it gave itself.
 */
export async function guard(args: string[]): Promise<number> {
  const { options, command } = splitCommand(args);
  let containers: Containers;
  try {
    containers = jobContainers.ofThisSystem();
  } catch (error) {
    // A system with no container has no guard to be.
    if (error instanceof NoAnswer) return NO_GUARD;
    throw error;
  }
  process.exit(await containers.guard(Number(options[0]), command));
}
