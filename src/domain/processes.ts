/** Names one process for ever: a pid alone is given again to another one. */
export interface ProcessIdentity {
  pid: number;
  /** When it started. */
  born: string;
}

export interface Process {
  pid: number;
  parent: number;
}

/**
 * The moment a process started, from what the system says: the digits after the last colon (ticks, microseconds
 * or a FILETIME). Exact: a FILETIME is above 2^53, where a `Number` no more tells two starts apart. Undefined when
 * those are no digits.
 */
function startedAt(start: string | undefined): bigint | undefined {
  const moment = start?.split(":").at(-1);
  return moment !== undefined && /^\d+$/.test(moment) ? BigInt(moment) : undefined;
}

/**
 * Whether a process may be the child of the one its parent pid names: unless that one started after it, which is a
 * pid given again to another process. Born in the same tick is a child (it may start as fast as that). Two starts
 * that cannot both be read cannot say so, and the process is held (a setuid program on macOS). The one rule of
 * this: no other code compares two starts.
 */
export function mayBeChildOf(child: string | undefined, parent: string | undefined): boolean {
  const born = startedAt(child);
  const older = startedAt(parent);
  return born === undefined || older === undefined || born >= older;
}

/**
 * Every process a job holds: its roots (the command at a terminal, the processes of its session in a
 * container), and each process whose parent is held now and did not start before that parent. A process that
 * left on purpose (a double fork, whose parent ended) is reparented, so it is not held: the one rule for every
 * read of a job (its memory, its members, every stop), by `mayBeChildOf`. The roots come first, and each process
 * after its parent.
 */
export function heldBy(
  processes: readonly Process[],
  roots: readonly number[],
  startOf: (pid: number) => string | undefined,
): number[] {
  const held = new Set(roots);
  const children = Map.groupBy(processes, (process) => process.parent);
  const todo = [...roots];
  for (let parent = todo.pop(); parent !== undefined; parent = todo.pop()) {
    const older = startOf(parent);
    for (const { pid } of children.get(parent) ?? []) {
      if (held.has(pid) || !mayBeChildOf(startOf(pid), older)) continue;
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
