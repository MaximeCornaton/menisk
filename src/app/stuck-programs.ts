import { appOf, leavingPrograms, memoryOfThese } from "../adapters/processes.ts";
import type { JobMemory } from "../domain/memory.ts";
import type { ProcessIdentity } from "../domain/processes.ts";
import { stuckSince } from "../domain/stuck.ts";
import { SECOND } from "../domain/units.ts";

/** Programs that ended and that the system still keeps, with their memory. */
export interface StuckPrograms {
  programs: number;
  memory: JobMemory;
  /** The applications they were started from, which free them when they quit; empty when the system names none. */
  apps: readonly string[];
}

/** GB under which they are not worth a word. */
const WORTH_TELLING = 1;
/** Between the two looks of a command that prints once: longer than any program takes to leave. */
const BETWEEN_LOOKS = SECOND;

function toldOf(stuck: readonly ProcessIdentity[]): StuckPrograms | undefined {
  const memory = memoryOfThese(stuck);
  if (memory.gb < WORTH_TELLING) return undefined;
  const apps = new Set(stuck.flatMap(({ pid }) => appOf(pid) ?? []));
  return { programs: stuck.length, memory, apps: [...apps].sort() };
}

/** For a screen that looks again and again: each look is judged with the one before it. */
export function watchStuckPrograms(): () => StuckPrograms | undefined {
  let before = leavingPrograms();
  return () => {
    const now = leavingPrograms();
    const stuck = stuckSince(before, now);
    before = now;
    return toldOf(stuck);
  };
}

/** For an answer printed once. The second look is waited for only when the first one found something worth it. */
export async function stuckPrograms(
  pause: (ms: number) => Promise<unknown> = Bun.sleep,
): Promise<StuckPrograms | undefined> {
  const before = leavingPrograms();
  if (!toldOf(before)) return undefined;
  await pause(BETWEEN_LOOKS);
  return toldOf(stuckSince(before, leavingPrograms()));
}
