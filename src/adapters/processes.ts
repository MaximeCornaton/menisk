import type { Container, Containers, Running } from "../domain/container.ts";
import { BYTES_PER_GB } from "../domain/machine.ts";
import type { Process, ProcessIdentity } from "../domain/processes.ts";
import { heldBy, Roster } from "../domain/processes.ts";
import type { NamedProcess } from "../domain/session.ts";
import type { ProcessLook, System } from "../domain/system.ts";
import type { Environment } from "../domain/workers.ts";
import { NoAnswer } from "./no-answer.ts";
import { cannotList, climb, type Send, signalTo } from "./stop.ts";
import { system } from "./system.ts";

/** The machine does not sleep for being idle while this process lives (see `System.keepAwake`). */
export function keepAwake(pid: number): void {
  system.keepAwake(pid);
}

/** A new look at the processes: the one entry of every act that reads them, which keeps it for that act only. */
export function lookAtProcesses(): ProcessLook {
  return system.look();
}

/** Every process that lives, with its program. */
export function namedProcesses(): NamedProcess[] {
  const look = lookAtProcesses();
  return look.processes().map((process) => ({ ...process, path: look.pathOf(process.pid) }));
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

/**
 * The start of a process as a stop and a measure read it: a system that cannot say reads as an unreadable
 * start, which holds a process (see `heldBy`) and is never taken for the same one (see `Roster`).
 */
function readableStart(look: ProcessLook, pid: number): string | undefined {
  try {
    return look.startOf(pid);
  } catch (error) {
    if (error instanceof NoAnswer) return undefined;
    throw error;
  }
}

/** The roots of a stored command: itself while it is the process it was, else none. */
export function rootOf(look: ProcessLook, { pid, born }: ProcessIdentity): number[] {
  return readableStart(look, pid) === born ? [pid] : [];
}

/**
 * The memory all that a job holds below these roots needs, in GB (see `heldBy`). The resident size leaves out
 * what was compressed or swapped, so it falls just when the machine is full; the system's own count does not.
 */
export function memoryOf(look: ProcessLook, roots: readonly number[]): number {
  const held = heldBy(look.processes(), roots, (pid) => readableStart(look, pid));
  return held.reduce((sum, pid) => sum + look.memoryOf(pid), 0) / BYTES_PER_GB;
}

/**
 * The one way a command is started below the screen in priority: `start` is given the command that carries the
 * priority where the system can (see `BelowScreen`), and what it started is lowered once it has, where it could not.
 */
async function startBelowScreen<Started>(
  command: readonly string[],
  start: (command: string[]) => Started | Promise<Started>,
  pidOf: (started: Started) => number,
): Promise<Started> {
  const started = await start(system.belowScreen.command(command));
  system.belowScreen.started(pidOf(started));
  return started;
}

/** Starts a command on the caller's own stdin, stdout and stderr, below the screen in priority. */
export function launch(command: readonly string[], env: Environment): Promise<Bun.Subprocess> {
  return startBelowScreen(
    command,
    (lowered) => {
      const child = Bun.spawn(lowered, { stdio: ["inherit", "inherit", "inherit"], env });
      // One that never ends, even forced, must not keep this process alive: whoever waits for it does.
      child.unref();
      return child;
    },
    (child) => child.pid,
  );
}

/** What the stop of a command at a terminal needs of it: its pid is a root only while it has not ended. */
export type Command = Pick<Bun.Subprocess, "pid" | "exitCode" | "signalCode" | "exited" | "kill">;

/**
 * A command started beside the queue, or by a wrapper that has a terminal, as it always was: its whole
 * process tree is what it needs, and what is stopped. The terminal gives it its signals itself.
 */
export function runningTree(child: Command, port: Pick<System, "look"> = system): Running {
  // Bun reaps the command itself, so its pid may be another process's once it ended: it is a root only while
  // it lives. Bun marks the end after the reap, so on a system without pidfd a pid reused in between is
  // possible, practically never.
  const roots = () => (child.exitCode === null && child.signalCode === null ? [child.pid] : []);
  return {
    exited: child.exited,
    measure: () => memoryOf(port.look(), roots()),
    forward: () => {},
    stop: (grace, say) =>
      stopHeld(
        roots,
        (pid, name) => (pid === child.pid ? child.kill(name) : signalTo(pid, name)),
        grace,
        say,
        port,
      ),
    detach: () => {},
  };
}

/** A container is only asked about on a system that has them: a stored job holds none elsewhere. */
function containers(): Containers {
  if (!system.containers) throw new NoAnswer("this system has no container");
  return system.containers;
}

/** The pids in a container now, without its guard. Throws `NoAnswer` when the system does not tell. */
export function membersOf(container: Container, wrapper: ProcessIdentity): number[] {
  return containers().members(container, wrapper);
}

/** Starts a command in a container of its own, below the screen in priority. */
export function startInContainer(command: readonly string[], env: Environment) {
  return startBelowScreen(
    command,
    (lowered) => containers().start(lowered, env),
    (started) => started.command.pid,
  );
}

/**
 * Whether a command is started in a container of its own: the system has containers, and this program
 * has no controlling terminal, which keeps the way v0.2.0 reached its commands.
 */
export function startsInContainer(): boolean {
  return system.containers !== undefined && !system.containers.hasTerminal();
}

/** GB that all the members of a container need, the guard apart. Throws `NoAnswer` when it cannot tell. */
export function memoryOfMembers(container: Container, wrapper: ProcessIdentity): number {
  return containers().memory(container, wrapper);
}

/** The session that a command leads when it is started in a session of its own (`detached`). */
export function sessionLedBy({ pid, born }: ProcessIdentity): Container {
  return { kind: "session", id: pid, born };
}

/**
 * What a command that leads its session holds now, itself included while it is the process it was: its session
 * where the system has containers, else the tree below it (see `heldBy`). Throws `NoAnswer` when the system does
 * not list its processes.
 */
export function holdingOf(root: ProcessIdentity): number[] {
  const look = lookAtProcesses();
  if (system.containers) {
    return [...rootOf(look, root), ...membersOf(sessionLedBy(root), root)];
  }
  const roots = rootOf(look, root);
  return roots.length === 0
    ? []
    : heldBy(look.processes(), roots, (pid) => readableStart(look, pid));
}

/** Ends at once all that a command that leads its session holds (see `holdingOf`): a stop with no grace. */
export async function forceHolding(root: ProcessIdentity): Promise<void> {
  if (system.containers) stopMembers(sessionLedBy(root), root, true);
  else await stopTree(root, 0);
}

/** One step of the end of a container that nobody watches: asks all of it to end, or forces it. */
export function stopMembers(container: Container, wrapper: ProcessIdentity, force: boolean): void {
  containers().stop(container, wrapper, force);
}

/** What runs first in `menisk run`, before any process is started: see `Containers.enter`. */
export function enterContainers(): void {
  system.containers?.enter();
}

/**
 * Asks a process and all those below it to stop, then forces what is left after `grace` ms. Does
 * nothing when the process has ended, even if its pid is now the one of another.
 */
export async function stopTree(
  root: ProcessIdentity,
  grace: number,
  port: Pick<System, "look"> = system,
): Promise<void> {
  await stopHeld(
    (look) => rootOf(look, root),
    (pid, name) => signalTo(pid, name),
    grace,
    () => {},
    port,
  );
}

/**
 * The stop of a command that has no container: what it holds, as read at each look (see `heldBy`, `Roster`),
 * ended by the one stop. It needs no list of the processes to end its roots, and so never fails for want of
 * one: it says so once, and ends what it can find without it.
 */
export async function stopHeld(
  roots: (look: ProcessLook) => number[],
  send: Send,
  grace: number,
  say: (text: string) => void,
  port: Pick<System, "look"> = system,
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
  await climb(
    {
      // One look for each step of the stop: what is held is read where it is, never from an earlier look.
      look: () => {
        const look = port.look();
        const startOf = (pid: number) => readableStart(look, pid);
        const rooted = roots(look);
        const found = rooted.length === 0 ? [] : heldBy(listed(look), rooted, startOf);
        return roster.look(found, startOf);
      },
      // The children before their parent.
      ask: (held) => {
        for (const pid of held.toReversed()) send(pid, "SIGTERM");
      },
      force: (held) => {
        for (const pid of held.toReversed()) send(pid, "SIGKILL");
      },
    },
    grace,
  );
}
