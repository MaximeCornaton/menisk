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

/** The processes below this one, a parent before its children. */
export function descendantsOf(processes: readonly Process[], pid: number): Process[] {
  const children = Map.groupBy(processes, (process) => process.parent);
  const below = (parent: number): Process[] =>
    (children.get(parent) ?? []).flatMap((child) => [child, ...below(child.pid)]);
  return below(pid);
}

/**
 * What a job held, remembered from one look to the next. A process whose parent ended is no more found below
 * its root, so one seen once stays held while it is the process that was seen (same start). A process whose start
 * cannot be read is never remembered: it is only signalled while it is found.
 */
export class Seen {
  readonly #starts = new Map<number, string>();

  /** Notes what is found now; gives every pid seen so far that still is the process seen. */
  look(found: readonly number[], startOf: (pid: number) => string | undefined): number[] {
    for (const pid of found) {
      const start = this.#starts.has(pid) ? undefined : startOf(pid);
      if (start !== undefined) this.#starts.set(pid, start);
    }
    for (const [pid, start] of this.#starts) {
      if (startOf(pid) !== start) this.#starts.delete(pid);
    }
    return [...this.#starts.keys()];
  }

  forget(pid: number): void {
    this.#starts.delete(pid);
  }
}
