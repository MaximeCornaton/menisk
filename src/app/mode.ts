import { budgetOf, type Facts } from "../adapters/machine.ts";
import type { Act } from "../domain/acts.ts";
import { type AgedFull, aged, type Mode, offers } from "../domain/mode.ts";
import type { QueueReading, StoredQueue } from "../domain/stored-queue.ts";
import { blocking } from "./while-busy.ts";

/** What the mode gives. */
export interface ModeStatus {
  /** GB the large jobs may book together. */
  large: number;
  /** `full` when it is the mode, absent in balanced. */
  mode?: AgedFull | undefined;
}

/** The mode of the queue at `now`: a reading, which makes and writes nothing. */
export function modeStatus(
  reading: Pick<QueueReading, "readAct" | "mode">,
  act: Act,
  facts: Facts,
  now: number,
): ModeStatus {
  const choice = blocking(act, (attempt) =>
    reading.readAct(attempt, () => reading.mode.chosenMode()),
  );
  const { capacity, mode } = budgetOf(facts, choice);
  return { large: capacity.large.memory, mode: mode && aged(mode, now) };
}

/**
 * Keeps the choice in the queue, which it makes if there is none, so that no choice is lost, and gives the GB the
 * large jobs may book under it. The mode already in force keeps the date of its choice. A mode the system does not
 * offer is not written. It applies to the next starts, of the jobs that wait too: nothing running is touched.
 */
export function chooseMode(
  store: Pick<StoredQueue, "writeAct" | "mode">,
  act: Act,
  facts: Facts,
  mode: Mode,
  now: number,
): number | "not offered" {
  if (!offers(mode, facts.lendsMemory)) return "not offered";
  blocking(act, (attempt) => store.writeAct(attempt, () => store.mode.chooseMode(mode, now)));
  return budgetOf(facts, { mode, chosenAt: now }).capacity.large.memory;
}
