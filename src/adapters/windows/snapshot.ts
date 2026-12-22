import type { ProcessRecord } from "./parse.ts";

/** Every process that lives, by pid. */
export type Processes = Map<number, ProcessRecord>;

/**
 * The processes that Windows lists, read once for a whole synchronous turn: a pid, its parent, its start and its
 * memory are all asked of the same instant, and the next turn reads again. One rule keeps the turn from hiding what
 * is new: a pid that the snapshot of the turn does not hold may be a process made since it was read (a command
 * that was just started), so it is looked for in a fresh snapshot, which then serves the rest of the turn.
 */
export class Snapshots {
  #now: Processes | undefined;

  /** `read` lists the processes; `endOfTurn` calls what it is given once the synchronous turn is over. */
  constructor(
    private readonly read: () => Processes,
    private readonly endOfTurn: (end: () => void) => void,
  ) {}

  /** Every process of the snapshot of this turn. */
  all(): Processes {
    return this.#now ?? this.#take();
  }

  /** One process: undefined when not even a fresh snapshot holds it. */
  record(pid: number): ProcessRecord | undefined {
    return this.all().get(pid) ?? this.#take().get(pid);
  }

  #take(): Processes {
    if (this.#now === undefined) {
      this.endOfTurn(() => {
        this.#now = undefined;
      });
    }
    this.#now = this.read();
    return this.#now;
  }
}
