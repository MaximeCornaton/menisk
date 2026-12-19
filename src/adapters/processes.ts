import type { Container, Running } from "../domain/container.ts";
import type { Process, ProcessIdentity } from "../domain/processes.ts";
import { descendantsOf } from "../domain/processes.ts";
import type { NamedProcess } from "../domain/session.ts";
import type { Environment } from "../domain/workers.ts";
import { endOf, type Held } from "./ladder.ts";
import { NoAnswer } from "./no-answer.ts";
import { Roster } from "./roster.ts";
import { system } from "./system.ts";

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
  return {
    exited: child.exited,
    measure: () => memoryOf(processes(), child.pid),
    stop: async (patience, asked) => {
      const root = identityOf(child.pid);
      if (root) await endOf(heldBelow(root), patience, asked, child.exited);
    },
    // The system does not list processes: the command itself is what is left to stop.
    stopGroup: (patience, asked) => endOf(heldRoot(child), patience, asked, child.exited),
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
 * nothing when the process has ended, even if its pid is now the one of another.
 */
export async function stopTree(root: ProcessIdentity, grace: number): Promise<void> {
  await endOf(heldBelow(root), { answer: 0, grace });
}

/**
 * What a process tree holds: the root and all below it, noted by pid and start and looked at again each time,
 * so that what the root started is still stopped once the root has ended. A terminal gave the command
 * its signals, so none is given to it alone.
 */
function heldBelow(root: ProcessIdentity): Held {
  const roster = new Roster(startOf);
  if (startOf(root.pid) === root.born) roster.note([root.pid]);
  const look = () => {
    const known = roster.note([]);
    const all = processes();
    return roster.note(known.flatMap((pid) => descendantsOf(all, pid).map((one) => one.pid)));
  };
  return {
    left: () => look().length,
    reach: () => {},
    signal: (name) => signal(look(), name),
  };
}

/** Only the command, which this process started and has not seen end: its pid is its own. */
function heldRoot(child: Bun.Subprocess): Held {
  return {
    left: () => (child.exitCode === null && child.signalCode === null ? 1 : 0),
    reach: () => {},
    signal: (name) => child.kill(name),
  };
}

function startOf(pid: number): string | undefined {
  return startTimes([pid]).get(pid);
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
