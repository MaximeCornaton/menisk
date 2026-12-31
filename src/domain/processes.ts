/** Names one process for ever: a pid alone is given again to another one. */
export interface ProcessIdentity {
  pid: number;
  /** When it started. */
  born: string;
}

/** Whether two name the same process: a pid alone may already be another one. */
const sameProcess = (one: ProcessIdentity, other: ProcessIdentity): boolean =>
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

/** A process as one text, to be written down; `identityIn` reads it back. The one home of this form. */
export function textOf({ pid, born }: ProcessIdentity): string {
  return `${pid}:${born}`;
}

/** Undefined for a text that names no process. */
export function identityIn(text: string): ProcessIdentity | undefined {
  const at = text.indexOf(":");
  return at < 1 ? undefined : { pid: Number(text.slice(0, at)), born: text.slice(at + 1) };
}

/** The moment a process started, from what the system says: the ticks or microseconds after the last colon. */
export function startedAt(start: string | undefined): number | undefined {
  const moment = start?.split(":").at(-1);
  return moment === undefined ? undefined : Number(moment);
}

/** The boot a start names before its moment, undefined where the system names none (macOS). */
function bootOf(start: string): string | undefined {
  const at = start.lastIndexOf(":");
  return at < 0 ? undefined : start.slice(0, at);
}

/** Whether two starts are told to be of two boots: nothing of one boot of a machine lives in another. */
export function ofTwoBoots(one: string, other: string): boolean {
  const [first, second] = [bootOf(one), bootOf(other)];
  return first !== undefined && second !== undefined && first !== second;
}

/**
 * Whether a program in the view `mine` (`System.view`) can judge what was written in the view `theirs`: a pid means
 * something in one view only. A program that cannot tell its view judges all, and so does every program what names no
 * view (an older menisk wrote it).
 */
export const judges = (mine: string | undefined, theirs: string | null): boolean =>
  mine === undefined || theirs === null || mine === theirs;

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
 * What one stop holds, from its first look to its end: what a look finds belongs to the stop until that process has
 * ended (same pid, same start). The first TERM may end a shell, and what the shell started is then no more found
 * through its parent. So each look holds from the roots of now and from every process found before that still
 * lives, with what those start meanwhile. What is found is held whatever its start says; a start that cannot be
 * read is never remembered.
 */
export class Roster {
  readonly #starts: Map<number, string>;

  /** `found` is what the earlier looks of the same stop found, when another process made them. */
  constructor(found: readonly ProcessIdentity[] = []) {
    this.#starts = new Map(found.map(({ pid, born }) => [pid, born]));
  }

  /**
   * One look of the stop: what it holds now, by the one rule (see `heldBy`), which is then remembered. The processes
   * are listed only when there is a root to hold from.
   */
  look(
    listed: () => readonly Process[],
    roots: readonly number[],
    startOf: (pid: number) => string | undefined,
  ): number[] {
    const from = this.unlisted(roots, startOf);
    const held = from.length === 0 ? [] : heldBy(listed(), from, startOf);
    for (const pid of held) {
      const start = startOf(pid);
      if (start !== undefined) this.#starts.set(pid, start);
    }
    return held;
  }

  /**
   * A look that cannot list the processes: these roots, and what the earlier looks found that still lives (same pid,
   * same start). It forgets only what has ended.
   */
  unlisted(roots: readonly number[], startOf: (pid: number) => string | undefined): number[] {
    for (const [pid, start] of this.#starts) {
      if (startOf(pid) !== start) this.#starts.delete(pid);
    }
    return [...new Set([...roots, ...this.#starts.keys()])];
  }

  /** What the last look found, for another process to go on with the stop. */
  found(): ProcessIdentity[] {
    return [...this.#starts].map(([pid, born]) => ({ pid, born }));
  }
}
