import type { Running } from "../domain/container.ts";
import { PassedThrough } from "../domain/exits.ts";
import { BYTES_PER_GB } from "../domain/machine.ts";
import type { Found, Process, ProcessIdentity } from "../domain/processes.ts";
import { heldBy, Roster } from "../domain/processes.ts";
import type { NamedProcess } from "../domain/session.ts";
import type { Ending, ProcessLook, System } from "../domain/system.ts";
import type { Environment } from "../domain/workers.ts";
import { NoAnswer } from "./no-answer.ts";
import { NotStarted, whyNotStarted } from "./not-started.ts";
import { BELOW_SCREEN, lowerSelfThenSpawn, ownPriorities } from "./priority.ts";
import { cannotList, climb, readableStart, SIGNAL_OF } from "./stop.ts";
import { system } from "./system.ts";

/** The machine does not sleep for being idle while this process lives (see `System.keepAwake`). */
export function keepAwake(pid: number): void {
  system.keepAwake(pid);
}

/**
 * The stop facade (`stopHeld`, `stopTree`, `runningTree`): every caller that ends processes goes through it, and it
 * reaches the system only through the `StopPort` (`look` and `end` of `System`). Plain functions: they own no state.
 */

/** A new look at the processes: the one entry of every act that reads them, which keeps it for that act only. */
export function lookAtProcesses(): ProcessLook {
  return system.look();
}

/** Every process that lives, with its program. */
export function namedProcesses(): NamedProcess[] {
  const look = lookAtProcesses();
  return look.processes().map((live) => ({ ...live, path: look.pathOf(live.pid) }));
}

/** When each of these processes started; one that has ended has no entry. */
export function startTimes(pids: readonly number[]): Map<number, string> {
  const look = lookAtProcesses();
  // Read as "they all ended", a system that does not answer would start every waiting job at once.
  startOfThisProcess(look);
  return new Map(
    pids.flatMap((pid) => {
      const start = look.startOf(pid);
      return start === undefined ? [] : [[pid, start]];
    }),
  );
}

export function thisProcess(): ProcessIdentity {
  return { pid: process.pid, born: startOfThisProcess(lookAtProcesses()) };
}

/** A system that cannot describe this very process describes none: it is a failure to answer, not an ended process. */
function startOfThisProcess(look: ProcessLook): string {
  const born = look.startOf(process.pid);
  if (born === undefined) throw new NoAnswer("the system does not describe processes");
  return born;
}

/** Undefined when the process has ended. */
export function identityOf(pid: number): ProcessIdentity | undefined {
  const born = startTimes([pid]).get(pid);
  return born === undefined ? undefined : { pid, born };
}

/** The starts of this look as a stop and a measure read them (see `readableStart`). */
export const startsOf =
  (look: ProcessLook) =>
  (pid: number): string | undefined =>
    readableStart(look.startOf, pid);

/** The roots of a stored command: itself while it is the process it was, else none. */
export function rootOf(look: ProcessLook, { pid, born }: ProcessIdentity): number[] {
  return startsOf(look)(pid) === born ? [pid] : [];
}

/**
 * The memory all that a job holds below these roots needs, in GB (see `heldBy`). The resident size leaves out
 * what was compressed or swapped, so it falls just when the machine is full; the system's own count does not.
 */
export function memoryOf(look: ProcessLook, roots: readonly number[]): number {
  const held = heldBy(look.processes(), roots, startsOf(look));
  return held.reduce((sum, pid) => sum + look.memoryOf(pid), 0) / BYTES_PER_GB;
}

/**
 * The one way a command is started below the screen in priority: this process is lowered to `level` right before
 * `spawn` (see `lowerSelfThenSpawn`), and what `spawn` starts inherits it. `level` is the one place a test asks
 * another one.
 */
export function startBelowScreen<Started>(
  spawn: () => Started,
  level: number = BELOW_SCREEN,
): Started {
  return lowerSelfThenSpawn(level, ownPriorities, spawn);
}

/**
 * Starts a command on the caller's own stdin, stdout and stderr, below the screen in priority. Throws `NotStarted`
 * when the system cannot start it (a program that is missing): the command's own status is its own.
 */
export function launch(
  command: readonly string[],
  env: Environment,
  level?: number,
): Bun.Subprocess {
  return startBelowScreen(() => {
    try {
      // Not unreferenced here: on Windows the runtime never tells the end of a command that was (`exited` stays
      // pending). `runningTree` lets go of it when the wrapper stops waiting (`detach`).
      return Bun.spawn([...command], { stdio: ["inherit", "inherit", "inherit"], env });
    } catch (error) {
      throw new NotStarted(whyNotStarted(error), { cause: error });
    }
  }, level);
}

/** What a stop asks of the system: a look at the processes, and the end of one of them. */
export type StopPort = Pick<System, "look" | "end">;

/** What the stop of a command at a terminal needs of it: its pid is a root only while it has not ended. */
export type Command = Pick<
  Bun.Subprocess,
  "pid" | "exitCode" | "signalCode" | "exited" | "kill" | "unref"
>;

/**
 * A command started beside the queue, or by a wrapper that has a terminal, as it always was: its whole
 * process tree is what it needs, and what is stopped. The terminal gives it its signals itself.
 */
export function runningTree(child: Command, port: StopPort = system): Running {
  // Bun reaps the command itself, so its pid may be another process's once it ended: it is a root only while
  // it lives. Bun marks the end after the reap, so on a system without pidfd a pid reused in between is
  // possible, practically never.
  const roots = () => (child.exitCode === null && child.signalCode === null ? [child.pid] : []);
  // The command is ended through the runtime's own handle on it, which needs no list of the processes and is a
  // no-op once the command has exited; everything below it through the system, which checks who it ends.
  const end: System["end"] = (found, how) =>
    found.pid === child.pid ? child.kill(SIGNAL_OF[how]) : port.end(found, how);
  return {
    exited: child.exited.then(PassedThrough.exited),
    measure: () => memoryOf(port.look(), roots()),
    forward: () => {},
    stop: (grace, say) => stopHeld(roots, grace, say, { look: port.look, end }),
    // One that never ends, even forced, must not keep this process alive: the wrapper stops waiting for it.
    detach: () => child.unref(),
  };
}

/**
 * Asks a process and all those below it to stop, then forces what is left after `grace` ms. Does
 * nothing when the process has ended, even if its pid is now the one of another.
 */
export async function stopTree(
  root: ProcessIdentity,
  grace: number,
  port: StopPort = system,
): Promise<void> {
  await stopHeld(
    (look) => rootOf(look, root),
    grace,
    () => {},
    port,
  );
}

/**
 * The stop of a command that has no container: what it holds, as read at each look (see `heldBy`, `Roster`),
 * ended by the one stop through `port.end`, which gives the start each was found with. It needs no list of the
 * processes to end its roots, and so never fails for want of one: it says so once, and ends what it can find
 * without it.
 */
export async function stopHeld(
  roots: (look: ProcessLook) => number[],
  grace: number,
  say: (text: string) => void,
  port: StopPort = system,
): Promise<void> {
  const roster = new Roster();
  let said = false;
  const listed = (look: ProcessLook): readonly Process[] => {
    try {
      return look.processes();
    } catch (error) {
      if (!(error instanceof NoAnswer)) throw error;
      if (!said) say(cannotList(error, "its command"));
      said = true;
      return [];
    }
  };
  // The children before their parent.
  const endAll = (held: readonly Found[], how: Ending) => {
    for (const found of held.toReversed()) port.end(found, how);
  };
  await climb(
    {
      // One look for each step of the stop: what is held is read where it is, never from an earlier look.
      look: () => {
        const look = port.look();
        const startOf = startsOf(look);
        const rooted = roots(look);
        const found = rooted.length === 0 ? [] : heldBy(listed(look), rooted, startOf);
        return roster.look(found, startOf);
      },
      ask: (held) => endAll(held, "ask"),
      force: (held) => endAll(held, "force"),
    },
    grace,
  );
}
