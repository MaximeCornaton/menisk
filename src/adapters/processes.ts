import type { Container, Running } from "../domain/container.ts";
import { Exit, PassedThrough } from "../domain/exits.ts";
import type { Process, ProcessIdentity } from "../domain/processes.ts";
import { heldBy, Roster } from "../domain/processes.ts";
import type { NamedProcess } from "../domain/session.ts";
import type { StartFailure } from "../domain/start-failure.ts";
import { StopLog, type StopRecord } from "../domain/stop-record.ts";
import type { Environment } from "../domain/workers.ts";
import { NoAnswer } from "./no-answer.ts";
import { startProgram } from "./start-program.ts";
import { cannotList, climb, type Send, signalTo } from "./stop.ts";
import { system } from "./system.ts";

export { canEnter } from "./start-program.ts";

const BYTES_PER_GB = 1024 ** 3;

/** The machine does not sleep for being idle while this process lives (see `System.keepAwake`). */
export function keepAwake(pid: number): void {
  system.keepAwake(pid);
}

/** Every process that lives. */
export function processes(): Process[] {
  return system.pids().flatMap((pid) => {
    const parent = system.parentOf(pid);
    return parent === undefined ? [] : [{ pid, parent }];
  });
}

/** Every process that lives, with its program. */
export function namedProcesses(): NamedProcess[] {
  return processes().map((live) => ({ ...live, path: system.pathOf(live.pid) }));
}

/** When each of these processes started; one that has ended has no entry. */
export function startTimes(pids: readonly number[]): Map<number, string> {
  // Read as "they all ended", a system that does not answer would start every waiting job at once.
  startOfThisProcess();
  return new Map(
    pids.flatMap((pid) => {
      const start = system.startOf(pid);
      return start === undefined ? [] : [[pid, start]];
    }),
  );
}

export function thisProcess(): ProcessIdentity {
  return { pid: process.pid, born: startOfThisProcess() };
}

/** A system that cannot describe this very process describes none: it is a failure to answer, not an ended process. */
function startOfThisProcess(): string {
  const born = system.startOf(process.pid);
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
function readableStart(pid: number): string | undefined {
  try {
    return system.startOf(pid);
  } catch (error) {
    if (error instanceof NoAnswer) return undefined;
    throw error;
  }
}

/** The roots of a stored command: itself while it is the process it was, else none. */
export function rootOf({ pid, born }: ProcessIdentity): number[] {
  return readableStart(pid) === born ? [pid] : [];
}

/**
 * The memory all that a job holds below these roots needs, in GB (see `heldBy`). The resident size leaves out
 * what was compressed or swapped, so it falls just when the machine is full; the system's own count does not.
 */
export function memoryOf(processes: readonly Process[], roots: readonly number[]): number {
  return (
    heldBy(processes, roots, readableStart).reduce((sum, pid) => sum + system.memoryOf(pid), 0) /
    BYTES_PER_GB
  );
}

/** A command beside any container; `pid` is undefined when it could not be started. */
export interface Launched {
  running: Running;
  pid: number | undefined;
}

/** Starts a command on the caller's own stdin, stdout and stderr, below the screen in priority. */
export function launch(command: readonly string[], env: Environment, folder: string): Launched {
  const start = startProgram(folder, niced(command, Bun.which("nice")), env, [
    "inherit",
    "inherit",
    "inherit",
  ]);
  if ("failure" in start) return { running: notStarted(start.failure), pid: undefined };
  // One that never ends, even forced, must not keep this process alive: whoever waits for it does.
  start.child.unref();
  return { running: runningTree(start.child), pid: start.child.pid };
}

/** A command that could not be started has ended at once, as a shell tells it: nothing of it runs. */
function notStarted({ ending, said }: StartFailure): Running {
  return {
    exited: passedThrough(Promise.resolve(Exit.run.exit(ending).status)),
    said: () => said,
    measure: () => 0,
    forward: () => {},
    stop: async () => {},
    detach: () => {},
  };
}

const passedThrough = (status: Promise<number>) => status.then(PassedThrough.exited);

/** What the stop of a command at a terminal needs of it: its pid is a root only while it has not ended. */
export type Command = Pick<Bun.Subprocess, "pid" | "exitCode" | "signalCode" | "exited" | "kill">;

/**
 * A command started beside the queue, or by a wrapper that has a terminal, as it always was: its whole
 * process tree is what it needs, and what is stopped. The terminal gives it its signals itself.
 */
export function runningTree(child: Command): Running {
  // Bun reaps the command itself, so its pid may be another process's once it ended: it is a root only while
  // it lives. Bun marks the end after the reap, so on a system without pidfd a pid reused in between is
  // possible, practically never.
  const roots = () => (child.exitCode === null && child.signalCode === null ? [child.pid] : []);
  return {
    exited: passedThrough(child.exited),
    measure: () => memoryOf(processes(), roots()),
    forward: () => {},
    stop: (grace, say, record) =>
      stopHeld(
        roots,
        (pid, name) => (pid === child.pid ? child.kill(name) : signalTo(pid, name)),
        grace,
        say,
        record,
      ),
    detach: () => {},
  };
}

/** The pids in a container now, without its guard (see `Containers.members`). */
export function membersOf(
  container: Container,
  wrapper: ProcessIdentity,
  roster?: Roster,
): number[] {
  return system.containers.members(container, wrapper, roster);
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

/** One look of the stop of a command without a container: what these roots and its `roster` hold now. */
function lookAtCommand(
  roster: Roster,
  roots: readonly number[],
  listed: () => readonly Process[] = processes,
): number[] {
  return roster.look(listed, roots, readableStart);
}

/**
 * What a command without a container holds for its stop now: the command while it is the process it was, and what
 * the `roster` of the stop holds. Throws `NoAnswer` when the processes cannot be listed.
 */
export function heldOfCommand(command: ProcessIdentity | null, roster: Roster): number[] {
  return lookAtCommand(roster, command ? rootOf(command) : []);
}

/**
 * One step of the end of a job that nobody watches: asks to end, or forces, the processes `claimed` in the record of
 * its stop, and no other. A container has its way; a command without one is signalled process by process.
 */
export function stopMembers(
  container: Container | null,
  wrapper: ProcessIdentity,
  force: boolean,
  claimed: readonly ProcessIdentity[],
): void {
  if (container) {
    system.containers.stop(container, wrapper, force, claimed);
    return;
  }
  signalChildrenFirst(claimed.flatMap(rootOf), force ? "SIGKILL" : "SIGTERM", signalTo);
}

/** Signals processes in the order opposite to the one they were found in: the children before their parent. */
function signalChildrenFirst(pids: readonly number[], name: NodeJS.Signals, send: Send): void {
  for (const pid of pids.toReversed()) send(pid, name);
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
export async function stopTree(
  root: ProcessIdentity,
  grace: number,
  record: StopRecord,
): Promise<void> {
  await stopHeld(
    () => rootOf(root),
    (pid, name) => signalTo(pid, name),
    grace,
    () => {},
    record,
  );
}

/**
 * The stop of a command that has no container: what it holds, as read at each look (see `Roster`),
 * ended by the one stop. It needs no list of the processes to end its roots, and so never fails for want of
 * one: it says so once, and ends what it can find without it.
 */
export async function stopHeld(
  roots: () => number[],
  send: Send,
  grace: number,
  say: (text: string) => void,
  record: StopRecord,
): Promise<void> {
  const roster = new Roster();
  const log = new StopLog(record, roster);
  let said = false;
  const listed = (): Process[] => {
    try {
      return processes();
    } catch (error) {
      if (!(error instanceof NoAnswer)) throw error;
      if (!said) say(cannotList(error, "its command"));
      said = true;
      return [];
    }
  };
  await climb(
    {
      look: () => lookAtCommand(roster, roots(), listed),
      keep: (stop) => log.keep(stop),
      ask: (held) => signalChildrenFirst(held, "SIGTERM", send),
      force: (held) => signalChildrenFirst(held, "SIGKILL", send),
    },
    grace,
  );
}
