import type { Container, Running } from "../domain/container.ts";
import type { Process, ProcessIdentity } from "../domain/processes.ts";
import { descendantsOf, Seen } from "../domain/processes.ts";
import type { NamedProcess } from "../domain/session.ts";
import type { Environment } from "../domain/workers.ts";
import { NoAnswer } from "./no-answer.ts";
import { system } from "./system.ts";

const RECHECK = 200;
const BYTES_PER_GB = 1024 ** 3;

/** Every process that lives. */
export function processes(): Process[] {
  return system.pids().flatMap((pid) => {
    const parent = system.parentOf(pid);
    return parent === undefined ? [] : [{ pid, parent }];
  });
}

/** Every process that lives, with its program. */
export function namedProcesses(): NamedProcess[] {
  return processes().map((process) => ({ ...process, path: system.pathOf(process.pid) }));
}

/** When each of these processes started; one that has ended has no entry. */
export function startTimes(pids: readonly number[]): Map<number, string> {
  // Read as "they all ended", a system that does not answer would start every waiting job at once.
  if (system.startOf(process.pid) === undefined)
    throw new NoAnswer("the system does not describe processes");
  return new Map(
    pids.flatMap((pid) => {
      const start = system.startOf(pid);
      return start === undefined ? [] : [[pid, start]];
    }),
  );
}

export function thisProcess(): ProcessIdentity {
  // startTimes reads this process, or throws.
  return identityOf(process.pid) as ProcessIdentity;
}

/** Undefined when the process has ended. */
export function identityOf(pid: number): ProcessIdentity | undefined {
  const born = startTimes([pid]).get(pid);
  return born === undefined ? undefined : { pid, born };
}

/**
 * The memory a process and all those below it need, in GB. The resident size leaves out what was
 * compressed or swapped, so it falls just when the machine is full; the system's own count does not.
 */
export function memoryOf(processes: readonly Process[], root: number): number {
  const tree = [root, ...descendantsOf(processes, root).map((process) => process.pid)];
  return tree.reduce((sum, pid) => sum + system.memoryOf(pid), 0) / BYTES_PER_GB;
}

/** Starts a command on the caller's own stdin, stdout and stderr, below the screen in priority. */
export function launch(command: readonly string[], env: Environment): Bun.Subprocess {
  const child = Bun.spawn(niced(command, Bun.which("nice")), {
    stdio: ["inherit", "inherit", "inherit"],
    env,
  });
  // One that never ends, even forced, must not keep this process alive: whoever waits for it does.
  child.unref();
  return child;
}

/**
 * A command started beside the queue, or by a wrapper that has a terminal, as it always was: its whole
 * process tree is what it needs, and what is stopped. The terminal gives it its signals itself.
 */
export function runningTree(child: Bun.Subprocess): Running {
  const seen = new Seen();
  const stop = async (grace: number) => {
    const root = identityOf(child.pid);
    if (root) await stopTree(root, grace, seen);
  };
  return {
    exited: child.exited,
    measure: () => {
      const all = processes();
      const below = descendantsOf(all, child.pid).map((process) => process.pid);
      seen.look(below, system.startOf);
      return memoryOf(all, child.pid);
    },
    forward: () => {},
    // The stop needs no list to end the command, so there is nothing to fall back to.
    stopGroup: stop,
    stop,
    detach: () => {},
  };
}

/** The pids in a container now, without its guard. Throws `NoAnswer` when the system does not tell. */
export function membersOf(container: Container, wrapper: ProcessIdentity): number[] {
  return system.containers.members(container, wrapper);
}

/** Starts a command in a container of its own, below the screen in priority. */
export function startInContainer(command: readonly string[], env: Environment) {
  return system.containers.start(niced(command, Bun.which("nice")), env);
}

/** Whether this program has a controlling terminal, which keeps the way v0.2.0 reached its commands. */
export function hasTerminal(): boolean {
  return system.containers.hasTerminal();
}

/** GB that all the members of a container need, the guard apart. Throws `NoAnswer` when it cannot tell. */
export function memoryOfMembers(container: Container, wrapper: ProcessIdentity): number {
  return system.containers.memory(container, wrapper);
}

/** One step of the end of a container that nobody watches: asks all of it to end, or forces it. */
export function stopMembers(container: Container, wrapper: ProcessIdentity, force: boolean): void {
  system.containers.stop(container, wrapper, force);
}

/** What runs first in `menisk run`, before any process is started: see `Containers.enter`. */
export function enterContainers(): void {
  system.containers.enter();
}

/** Without a `nice` in the path (a minimal image) the command runs at its own priority: it still runs. */
export function niced(command: readonly string[], nice: string | null): string[] {
  return nice ? [nice, "-n", "10", ...command] : [...command];
}

/**
 * Asks a process and all those below it to stop, then forces what is left after `grace` ms. Does
 * nothing when the process has ended, even if its pid is now the one of another. What is listed now is
 * all signalled, with no check; what `seen` remembers is added while it is still the process seen. When the
 * processes cannot be listed, what is remembered and the root are the whole of it.
 */
export async function stopTree(
  root: ProcessIdentity,
  grace: number,
  seen = new Seen(),
): Promise<void> {
  const found = below(root.pid);
  const remembered = seen.look(found, system.startOf).filter((pid) => pid !== root.pid);
  const tree = [...new Set([...remembered, ...found, root.pid])];
  const born = startTimes(tree);
  if (born.get(root.pid) !== root.born) return;
  const left = () => {
    const now = startTimes(tree);
    return tree.filter((pid) => now.has(pid) && now.get(pid) === born.get(pid));
  };
  signal(tree, "SIGTERM");
  const deadline = Date.now() + grace;
  while (left().length > 0 && Date.now() < deadline) await Bun.sleep(RECHECK);
  signal(
    left().flatMap((pid) => [...below(pid), pid]),
    "SIGKILL",
  );
}

/** The children before their parent; none when the system does not list the processes. */
function below(pid: number): number[] {
  try {
    return descendantsOf(processes(), pid)
      .map((process) => process.pid)
      .reverse();
  } catch (error) {
    if (error instanceof NoAnswer) return [];
    throw error;
  }
}

function signal(pids: readonly number[], name: NodeJS.Signals): void {
  for (const pid of pids) {
    try {
      process.kill(pid, name);
    } catch (error) {
      // It has ended, or it belongs to another user (a command behind sudo).
      const code = error instanceof Error && "code" in error ? error.code : undefined;
      if (code !== "ESRCH" && code !== "EPERM") throw error;
    }
  }
}
