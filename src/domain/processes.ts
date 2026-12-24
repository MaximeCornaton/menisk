/** Names one process for ever: a pid alone is given again to another one. */
export interface ProcessIdentity {
  pid: number;
  /** When it started. */
  born: string;
}

/** Whether two name the same process: a pid alone may already be another one. */
export const sameProcess = (one: ProcessIdentity, other: ProcessIdentity): boolean =>
  one.pid === other.pid && one.born === other.born;

/**
 * The row of a `menisk run`, which has at most one in a queue. It is told by its process and never by an id: a queue
 * file moved aside and put back holds the row the run entered with, while the run had another id in the meantime.
 */
export const rowOf = <Row extends ProcessIdentity>(
  rows: readonly Row[],
  run: ProcessIdentity,
): Row | undefined => rows.find((row) => sameProcess(row, run));

export interface Process {
  pid: number;
  parent: number;
}

/** The moment a process started, from what the system says: the ticks or microseconds after the last colon. */
function startedAt(start: string | undefined): number | undefined {
  const moment = start?.split(":").at(-1);
  return moment === undefined ? undefined : Number(moment);
}

/**
 * Every process a job holds: its roots (the command at a terminal, the processes of its session in a
 * container), and each process whose parent is held now and did not start before that parent. A process that
 * left on purpose (a double fork, whose parent ended) is reparented, so it is not held: the one rule for every
 * read of a job (its memory, its members, every stop). Only two starts that can be read can say that a
 * process is older than its parent: when one is unreadable (a setuid program on macOS) the process is held, as it
 * was by the stop of a command at a terminal. The roots come first, and each process after its parent.
 */
export function heldBy(
  processes: readonly Process[],
  roots: readonly number[],
  startOf: (pid: number) => string | undefined,
): number[] {
  const held = new Set(roots);
  const children = Map.groupBy(processes, (live) => live.parent);
  const todo = [...roots];
  for (let parent = todo.pop(); parent !== undefined; parent = todo.pop()) {
    const older = startedAt(startOf(parent));
    for (const { pid } of children.get(parent) ?? []) {
      if (held.has(pid)) continue;
      const child = startedAt(startOf(pid));
      if (child !== undefined && older !== undefined && child < older) continue;
      held.add(pid);
      todo.push(pid);
    }
  }
  return [...held];
}

/**
 * What a stop held, remembered from one look to the next of that stop, and from its first look. The first TERM
 * may end a shell, and what the shell started is then no more found through its parent: those found at an
 * earlier look stay held while they are the process that was seen (same start). What is found now is held
 * whatever its start says; a start that cannot be read is never remembered.
 */
export class Roster {
  readonly #starts = new Map<number, string>();

  /** What is held now, then what an earlier look found and still is the same process. */
  look(found: readonly number[], startOf: (pid: number) => string | undefined): number[] {
    for (const pid of found) {
      const start = startOf(pid);
      if (start === undefined) this.#starts.delete(pid);
      else this.#starts.set(pid, start);
    }
    const here = new Set(found);
    for (const [pid, start] of this.#starts) {
      if (!here.has(pid) && startOf(pid) !== start) this.#starts.delete(pid);
    }
    return [...new Set([...found, ...this.#starts.keys()])];
  }

  forget(pid: number): void {
    this.#starts.delete(pid);
  }
}
