import type { Changes } from "../src/domain/decide.ts";
import { type HeldRefusal, type Refusals, refusalId } from "../src/domain/refusal.ts";

/** What a queue in memory keeps of the turns, written from a decision as `poll` writes the store. */
export class TurnsBook {
  readonly #served = new Map<number, number>();
  readonly #refusals = new Map<string, HeldRefusal>();

  readonly servedAt = (session: number): number | null => this.#served.get(session) ?? null;

  get refusals(): Refusals {
    return this.#refusals;
  }

  serve(session: number, at: number): void {
    this.#served.set(session, at);
  }

  keep({ refusals, served }: Pick<Changes, "refusals" | "served">): void {
    for (const one of refusals.ended) this.#refusals.delete(refusalId(one));
    for (const one of refusals.kept) this.#refusals.set(refusalId(one), one);
    for (const { session, at } of served) this.serve(session, at);
  }
}

/** A fixed sequence of whole numbers below a bound: a failure names its seed, which gives it again. */
export function sequence(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (state * 48271) % 2147483647;
    return state % below;
  };
}
