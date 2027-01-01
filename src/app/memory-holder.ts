import { type Clock, clock } from "../adapters/clock.ts";
import { readPressure } from "../adapters/machine.ts";
import { NoAnswer } from "../adapters/no-answer.ts";
import { leavingPrograms, memoryOfThese, othersMemory, residents } from "../adapters/processes.ts";
import { elapsedHere, type Reading } from "../domain/awake.ts";
import { type Holder, holderOf, type OthersMemory } from "../domain/holder.ts";
import { SECOND } from "../domain/units.ts";
import { followed, pidsHeld } from "./end-places.ts";
import type { QueueRows, ReadView } from "./queue-status.ts";

/** A view of the queue, with who holds the memory when somebody does. */
export type WithHolder<V> = V & { holder?: Holder };

/** Nobody is measured without a shortage. */
const underPressure = () => readPressure() !== "normal";
/** No figure of any process: where none is asked. */
const NONE: OthersMemory = new Map();

/** What `lookForHolder` is given of the processes this user may not read. Asked under pressure only: it takes seconds. */
export async function othersUnderPressure(): Promise<OthersMemory> {
  return answered(underPressure) ? await othersMemory() : NONE;
}

/** The least time between two readings of a screen: each takes about a second of processor. */
export const OTHERS_EVERY = 60 * SECOND;
/** How long the figures of a reading serve: past one that gives no answer, and the time the next takes to answer. */
export const OTHERS_KEPT = 3 * OTHERS_EVERY;

/**
 * `othersUnderPressure` for a screen that looks again and again, and never waits: a look gives the figures of the last
 * reading that answered, as long as they serve, and starts the next one when it is due. One reading is in flight at
 * most, and `close` ends it.
 */
export function watchOthers({ now }: Pick<Clock, "now"> = clock) {
  let last: { figures: OthersMemory; at: Reading } | undefined;
  let asking = false;
  let endedAt: Reading | undefined;
  const closed = new AbortController();
  const due = () => !asking && (!endedAt || elapsedHere(endedAt, now()) >= OTHERS_EVERY);
  const ask = async () => {
    asking = true;
    const figures = await othersMemory(closed.signal);
    endedAt = now();
    if (figures.size > 0) last = { figures, at: endedAt };
    asking = false;
  };
  return {
    look(): OthersMemory {
      if (due() && answered(underPressure)) void ask();
      return last && elapsedHere(last.at, now()) < OTHERS_KEPT ? last.figures : NONE;
    },
    close: () => closed.abort(),
  };
}

/**
 * The one door to "who holds the memory". Under pressure only, else no other process is measured, the processes are
 * listed, with `others` for those this user may not read, and then `read` reads the queue: a job that starts meanwhile
 * is known as ours, and one that ends is dropped at the exact reading. Nobody is named where the processes or the
 * memory of a job cannot be told, and what a row read here is known to hold is never called an outsider.
 */
export function lookForHolder<V extends ReadView>(
  read: () => V,
  others: OthersMemory,
): WithHolder<V> {
  const listed = answered(() => (underPressure() ? residents(others) : undefined));
  const view = read();
  const { status, rows, held } = view;
  if (!listed || status.pressure === "normal" || !held.complete) return view;
  const holder = answered(() => holderOf(listed, familyOf(rows), held.gb, memoryOfThese));
  return holder ? { ...view, holder } : view;
}

/** Undefined when the system does not answer. */
function answered<T>(look: () => T): T | undefined {
  try {
    return look();
  } catch (error) {
    if (!(error instanceof NoAnswer)) throw error;
    return undefined;
  }
}

/** The pids of the queue: those of every row, counted or not, and the programs on their way out (they have ended). */
function familyOf({ waiting, running, stops }: QueueRows): Set<number> {
  const jobs = followed(running, stops);
  const own = [...jobs, ...followed(waiting, stops)].flatMap(({ job, alive }) => [
    ...(alive.wrapper ? [job.pid] : []),
    ...(alive.command && job.command ? [job.command.pid] : []),
  ]);
  const leaving = leavingPrograms().map(({ pid }) => pid);
  return new Set([...jobs.flatMap((one) => pidsHeld(one)), ...own, ...leaving]);
}
