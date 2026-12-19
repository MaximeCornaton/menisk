/**
 * What a job held, remembered from one look to the next. A signal may end the process that started the
 * others, and they are then found through their parent no more: those seen stay while they are the
 * process that was seen (same start). A pid alone is never enough, the system gives it again.
 */
export class Roster {
  readonly #seen = new Map<number, string>();

  constructor(private readonly startOf: (pid: number) => string | undefined) {}

  /** Adds what was found, forgets what ended or became another process, and gives what is left. */
  note(found: readonly number[]): number[] {
    for (const [pid, start] of this.#seen) {
      if (this.startOf(pid) !== start) this.#seen.delete(pid);
    }
    for (const pid of found) {
      const start = this.startOf(pid);
      if (start !== undefined && !this.#seen.has(pid)) this.#seen.set(pid, start);
    }
    return [...this.#seen.keys()];
  }
}
