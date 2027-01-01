import { getPriority, setPriority } from "node:os";
import type { Container, Running } from "../domain/container.ts";
import { Exit, PassedThrough } from "../domain/exits.ts";
import type { OthersMemory, Resident } from "../domain/holder.ts";
import { type JobMemory, memoryOfProcesses, together } from "../domain/memory.ts";
import type { Process, ProcessIdentity } from "../domain/processes.ts";
import { heldBy, Roster } from "../domain/processes.ts";
import type { NamedProcess } from "../domain/session.ts";
import type { StartFailure } from "../domain/start-failure.ts";
import {
  type MadeStep,
  NO_RECORD,
  type StepOrder,
  StopLog,
  type StopRecord,
  type StopState,
} from "../domain/stop-record.ts";
import type { Environment } from "../domain/workers.ts";
import { NoAnswer } from "./no-answer.ts";
import { findsProgramToRun, processorTimeOf, startProgram } from "./start-program.ts";
import {
  climb,
  type Send,
  SIGNAL_OF,
  type Steps,
  signalTo,
  stepOnce,
  unlistedOnce,
} from "./stop.ts";
import { system } from "./system.ts";

export { canEnter } from "./folder.ts";

/** The machine does not sleep for being idle while this process lives (see `System.keepAwake`). */
export function keepAwake(pid: number): void {
  system.keepAwake(pid);
}

/** What this process starts ends when it crashes, whatever started this process (see `System.leaveCrashHandler`). */
export function leaveCrashHandler(): void {
  system.leaveCrashHandler();
}

/** Every process that lives. */
export function processes(): Process[] {
  return system.pids().flatMap((pid) => {
    const parent = system.parentOf(pid);
    return parent === undefined ? [] : [{ pid, parent }];
  });
}

/** The memory of the processes that this user may not read (see `System.othersMemory`). */
export const othersMemory = (unwanted?: AbortSignal): Promise<OthersMemory> =>
  system.othersMemory(unwanted);

/**
 * Every process that is told to hold memory, by its cheap figure, and one that this user may not read by its figure
 * in `others`. Throws `NoAnswer` when they are not listed.
 */
export function residents(others: OthersMemory): Resident[] {
  return system.pids().flatMap((pid) => {
    const own = system.ownMemoryOf(pid);
    const bytes = own.kind === "untold" ? others.get(pid) : undefined;
    const { gb } = memoryOfProcesses([pid], () =>
      bytes === undefined ? own : { kind: "told", bytes },
    );
    return gb > 0 ? [{ pid, path: system.pathOf(pid), gb, others: bytes !== undefined }] : [];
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

/** Which of these processes live now, asked of the system at once: a pid may already be another process. */
export function livingAmong(
  asked: readonly (ProcessIdentity | null)[],
): (one: ProcessIdentity | null) => boolean {
  const born = startTimes(asked.flatMap((one) => (one ? [one.pid] : [])));
  return (one) => one !== null && born.get(one.pid) === one.born;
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
 * The memory all that a job holds below these roots needs (see `heldBy`). The resident size leaves out
 * what was compressed or swapped, so it falls just when the machine is full; the system's own count does not.
 */
export function memoryBelow(processes: readonly Process[], roots: readonly number[]): JobMemory {
  return memoryOfThese(heldBy(processes, roots, readableStart));
}

/** The programs on their way out now (see `System.leaving`): none when the system does not list them. */
export function leavingPrograms(): ProcessIdentity[] {
  try {
    return system.leaving().flatMap((pid) => identityOf(pid) ?? []);
  } catch (error) {
    if (error instanceof NoAnswer) return [];
    throw error;
  }
}

/** The memory these processes need, and nothing below them. */
export const memoryOfThese = (pids: readonly number[]): JobMemory =>
  memoryOfProcesses(pids, system.memoryOf);

/** The application a program was started from (see `System.appOf`). */
export const appOf = (pid: number): string | undefined => system.appOf(pid);

/** A command beside any container; `pid` is undefined when it could not be started. */
interface Launched {
  running: Running;
  pid: number | undefined;
}

/** Starts a command on the caller's own stdin, stdout and stderr, below the screen in priority. */
export function launch(command: readonly string[], env: Environment, folder: string): Launched {
  const start = startProgram(folder, belowTheScreen(command, folder, env), env, [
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
    processorTime: () => undefined,
    measure: () => together([]),
    forward: () => {},
    stop: async () => undefined,
    detach: () => {},
  };
}

const passedThrough = (status: Promise<number>) => status.then(PassedThrough.exited);

/** What the stop of a command at a terminal needs of it: its pid is a root only while it has not ended. */
export type Command = Pick<
  Bun.Subprocess,
  "pid" | "exitCode" | "signalCode" | "exited" | "kill" | "resourceUsage"
>;

/**
 * A command started without a container (its wrapper has a terminal, it is inside another job, or none can be had),
 * as it always was: its whole process tree is what it needs, and what is stopped. The terminal gives it its signals
 * itself.
 */
export function runningTree(child: Command): Running {
  // Bun reaps the command itself, so its pid may be another process's once it ended: it is a root only while
  // it lives. Bun marks the end after the reap, so on a system without pidfd a pid reused in between is
  // possible, practically never.
  const roots = () => (child.exitCode === null && child.signalCode === null ? [child.pid] : []);
  return {
    exited: passedThrough(child.exited),
    processorTime: () => processorTimeOf(child),
    measure: () => memoryBelow(processes(), roots()),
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
export function startInContainer(command: readonly string[], env: Environment, folder: string) {
  return system.containers.start(belowTheScreen(command, folder, env), env, folder);
}

/** Whether this program has a controlling terminal, which keeps the way v0.2.0 reached its commands. */
export function hasTerminal(): boolean {
  return system.containers.hasTerminal();
}

/** What all the members of a container need, the guard apart. Throws `NoAnswer` when it cannot tell them. */
export function memoryOfMembers(container: Container, wrapper: ProcessIdentity): JobMemory {
  return system.containers.memory(container, wrapper);
}

/** One look of the stop of a command without a container: what these roots and its `roster` hold now. */
function lookAtCommand(roster: Roster, roots: readonly number[]): number[] {
  return roster.look(processes, roots, readableStart);
}

/** The roots of a command as its row holds it: none for a row with no command. */
function rootsOf(command: ProcessIdentity | null): number[] {
  return command ? rootOf(command) : [];
}

/**
 * What a command without a container holds for its stop now: the command while it is the process it was, and what
 * the `roster` of the stop holds. Throws `NoAnswer` when the processes cannot be listed.
 */
export function heldOfCommand(command: ProcessIdentity | null, roster: Roster): number[] {
  return lookAtCommand(roster, rootsOf(command));
}

/** What a stop of a command without a container adds to the one stop. */
interface CommandStop {
  roster?: Roster;
  record: StopRecord;
  /** Told when the processes cannot be listed (see `unlistedOnce`). */
  unlisted?: (error: NoAnswer) => void;
}

/**
 * How a command without a container is looked at and signalled by the stop: each process it holds (see `Roster`),
 * the children before their parent. It needs no list of the processes to end its roots, and so never fails for want
 * of one.
 */
function commandSteps(
  roots: () => number[],
  send: Send,
  { roster = new Roster(), record, unlisted }: CommandStop,
): Steps<number> {
  const log = new StopLog(record, roster);
  const signal = (held: readonly number[], name: NodeJS.Signals) => {
    // The order opposite to the one they were found in.
    for (const pid of held.toReversed()) send(pid, name);
  };
  return {
    look: () => {
      try {
        return { held: lookAtCommand(roster, roots()), listed: true };
      } catch (error) {
        if (!(error instanceof NoAnswer)) throw error;
        unlisted?.(error);
        return { held: roster.unlisted(roots(), readableStart), listed: false };
      }
    },
    keep: (stop) => log.keep(stop),
    ask: (held) => signal(held, SIGNAL_OF.term),
    force: (held) => signal(held, SIGNAL_OF.kill),
  };
}

/**
 * One step of the end of a job that nobody watches (see `Containers.step`): the one way a sweep signals. A command
 * with no container is looked at from the command itself.
 */
export function stepJob(
  container: Container | null,
  command: ProcessIdentity | null,
  roster: Roster,
  order: StepOrder,
): MadeStep {
  if (container) return system.containers.step(container, roster, order);
  return stepOnce(
    commandSteps(() => rootsOf(command), signalTo, { roster, record: NO_RECORD }),
    order,
  );
}

/** What runs first in `menisk run`, before any process is started: see `Containers.enter`. */
export function enterContainers(): void {
  system.containers.enter();
}

/**
 * The command as it is started. One whose program is seen not to run is left as it was asked, so that its start says
 * why in Menisk's own sentence, and not in one of `nice`. An interpreter that is missing or cannot be run is only found
 * by starting the script: `nice` says that one, with 127 or 126.
 */
function belowTheScreen(command: readonly string[], folder: string, env: Environment): string[] {
  const [program = ""] = command;
  const canNice = maySetPriority() && findsProgramToRun(program, folder, env);
  return niced(command, canNice ? Bun.which("nice") : null);
}

/** A sandbox may refuse it even the priority it has: `nice` would then complain before each command, for nothing. */
function maySetPriority(): boolean {
  try {
    setPriority(getPriority());
    return true;
  } catch {
    return false;
  }
}

/** Without a `nice` that can do it (a minimal image, a sandbox) the command runs at its own priority: it still runs. */
export function niced(command: readonly string[], nice: string | null): string[] {
  return nice ? [nice, "-n", "10", ...command] : [...command];
}

/** The stop of a command that has no container, by the one stop. */
export async function stopHeld(
  roots: () => number[],
  send: Send,
  grace: number,
  say: (text: string) => void,
  record: StopRecord,
): Promise<StopState | undefined> {
  const unlisted = unlistedOnce(say, "its command and what was found before");
  return climb(commandSteps(roots, send, { record, unlisted }), grace);
}
