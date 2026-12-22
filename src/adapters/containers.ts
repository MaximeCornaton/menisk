import type { Container, Containers } from "../domain/container.ts";
import type { ProcessIdentity } from "../domain/processes.ts";
import type { Environment } from "../domain/workers.ts";
import { NoAnswer } from "./no-answer.ts";
import { startBelowScreen } from "./processes.ts";
import { system } from "./system.ts";

/** Said when something that only a system with containers has is asked of one that has none. */
const NO_CONTAINERS = "this system has no container";

/**
 * The one reader of `System.containers`, a facade in a class (it owns the containers of this system, which are set
 * once) over a port that some systems do not have: whether a system has containers is asked here and nowhere else, so
 * that no caller tests for their absence on its own.
 */
export class JobContainers {
  constructor(private readonly own: Containers | undefined) {}

  /** Whether this system has containers. */
  get available(): boolean {
    return this.own !== undefined;
  }

  /**
   * Where a job that starts now is held: in a container when the system has them and this program has no
   * controlling terminal, which keeps the way v0.2.0 reached its commands; else beside them, undefined.
   */
  forNewJob(): Containers | undefined {
    return this.own !== undefined && !this.own.hasTerminal() ? this.own : undefined;
  }

  /**
   * The containers of this system, for what only a system with containers has (a stored container, the guard).
   * Throws `NoAnswer` elsewhere: a stored job holds none there.
   */
  ofThisSystem(): Containers {
    if (this.own === undefined) throw new NoAnswer(NO_CONTAINERS);
    return this.own;
  }
}

export const jobContainers = new JobContainers(system.containers);

/** The pids in a container now, without its guard. Throws `NoAnswer` when the system does not tell. */
export function membersOf(container: Container, wrapper: ProcessIdentity): number[] {
  return jobContainers.ofThisSystem().members(container, wrapper);
}

/** GB that all the members of a container need, the guard apart. Throws `NoAnswer` when it cannot tell. */
export function memoryOfMembers(container: Container, wrapper: ProcessIdentity): number {
  return jobContainers.ofThisSystem().memory(container, wrapper);
}

/** One step of the end of a container that nobody watches: asks all of it to end, or forces it. */
export function stopMembers(container: Container, wrapper: ProcessIdentity, force: boolean): void {
  jobContainers.ofThisSystem().stop(container, wrapper, force);
}

/** Starts a command in a container of its own (see `JobContainers.forNewJob`), below the screen in priority. */
export function startInContainer(
  containers: Containers,
  command: readonly string[],
  env: Environment,
) {
  return startBelowScreen(command, (lowered) => containers.start(lowered, env));
}
