import { budgetOf, type Facts } from "../adapters/machine.ts";
import type { QueueReading, QueueStore } from "../adapters/queue-store.ts";
import type { Act } from "../domain/acts.ts";
import { type AgedFull, aged, type Choice, type Mode, offers } from "../domain/mode.ts";
import { blocking } from "./while-busy.ts";

/** What the mode gives. */
export interface ModeStatus {
  /** GB the large jobs may book together. */
  large: number;
  /** `full` when it is the mode, absent in balanced. */
  mode?: AgedFull | undefined;
}

function statusOf(facts: Facts, choice: Choice | undefined, now: number): ModeStatus {
  const { capacity, mode } = budgetOf(facts, choice);
  return { large: capacity.large.memory, mode: mode && aged(mode, now) };
}

/** The mode of the queue at `now`: a reading, which makes and writes nothing. */
export function modeStatus(
  reading: Pick<QueueReading, "readAct" | "chosenMode">,
  act: Act,
  facts: Facts,
  now: number,
): ModeStatus {
  const choice = blocking(act, (attempt) => reading.readAct(attempt, () => reading.chosenMode()));
  return statusOf(facts, choice, now);
}

/**
 * Keeps the choice in the queue, which it makes if there is none, so that no choice is lost. A mode the system does
 * not offer is not written. It applies to the next starts, of the jobs that wait too: nothing running is touched.
 */
export function chooseMode(
  store: Pick<QueueStore, "writeAct" | "chooseMode">,
  act: Act,
  facts: Facts,
  mode: Mode,
  now: number,
): ModeStatus | "not offered" {
  if (!offers(mode, facts.lendsMemory)) return "not offered";
  blocking(act, (attempt) => store.writeAct(attempt, () => store.chooseMode(mode, now)));
  return statusOf(facts, { mode, chosenAt: now }, now);
}
