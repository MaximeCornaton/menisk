import type { Process, ProcessIdentity } from "../domain/processes.ts";
import { descendantsOf } from "../domain/processes.ts";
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

/** What the queue waits for: a started command, or what stands in for one that could not start. */
export type Launched = Pick<Bun.Subprocess, "pid" | "exited" | "unref">;

/**
 * Starts a command on the caller's own stdin, stdout and stderr, below the screen in priority. One that
 * does not exist ends with 127, as a shell says it: on macOS and Linux `nice` says it, on Windows nothing
 * stands between this program and the system.
 */
export function launch(command: readonly string[], env: Environment): Launched {
  let child: Launched;
  try {
    child = system.lowPriority(command, (words) =>
      Bun.spawn([...words], { stdio: ["inherit", "inherit", "inherit"], env }),
    );
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
    process.stderr.write(`menisk: ${command.at(0) ?? ""}: command not found\n`);
    // No process: its pid belongs to nobody, so that nothing is measured nor stopped under it.
    child = { pid: -1, exited: Promise.resolve(127), unref: () => {} };
  }
  // One that never ends, even forced, must not keep this process alive: whoever waits for it does.
  child.unref();
  return child;
}

/** The command and what is below it, each named by its pid and its start: what the queue keeps of a job. */
export function identitiesBelow(all: readonly Process[], root: number): ProcessIdentity[] {
  const below = descendantsOf(all, root);
  const parents = new Map(below.map((one) => [one.pid, one.parent]));
  const born = startTimes([root, ...below.map((one) => one.pid)]);
  return [root, ...below.map((one) => one.pid)].flatMap((pid) => {
    const start = born.get(pid);
    // A pid that ended between the list and the start is another process now: it names nobody of the job.
    const stranger = parents.has(pid) && system.parentOf(pid) !== parents.get(pid);
    return start === undefined || stranger ? [] : [{ pid, born: start }];
  });
}

/** One of these processes lives: a pid that is another process now is not the one named. */
export function anyLives(identities: readonly ProcessIdentity[]): boolean {
  const born = startTimes(identities.map(({ pid }) => pid));
  return identities.some(({ pid, born: start }) => born.get(pid) === start);
}

/**
 * Asks these processes and all those below them to stop, then forces what is left after `grace` ms. Only
 * those that live with the very start named are stopped, and what is below them: a process that has ended
 * is not stopped, even if its pid is now the one of another.
 */
export async function stopTree(roots: readonly ProcessIdentity[], grace: number): Promise<void> {
  const tree = treeOf(roots);
  if (tree.length === 0) return;
  const born = startTimes(tree);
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

/** Every process of these that lives and every process below them, the children before their parent. */
function treeOf(roots: readonly ProcessIdentity[]): number[] {
  const born = startTimes(roots.map(({ pid }) => pid));
  const living = roots.filter(({ pid, born: start }) => born.get(pid) === start);
  if (living.length === 0) return [];
  const all = processes();
  return [...new Set(living.flatMap(({ pid }) => [...below(pid, all), pid]))];
}

/** The children before their parent. */
function below(pid: number, all: readonly Process[] = processes()): number[] {
  return descendantsOf(all, pid)
    .map((process) => process.pid)
    .reverse();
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
