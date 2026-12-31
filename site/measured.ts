/**
 * What the page says it measured, on one Mac: the memory of real commands of AI agents, and the time of the hook. The
 * balance draws the commands, "Your memory" shows the share its cubes take, and says under the balance how many
 * commands it rests on. This file is its one home.
 */

/** Milliseconds the hook takes before a command: for most lines, and for one that holds a direct command. */
export const HOOK_MS = { usual: 15, direct: 40 } as const;

/** A cube of the balance is one command in this many. */
export const PARTS = 100;

/** Cubes of the balance that stand for commands of about the same memory. */
export interface Group {
  cubes: number;
  /** GB of each, on average. */
  memory: number;
}

/**
 * Measured on one Mac from 2026-12-30 to 2026-12-31 (UTC): the commands run through Menisk whose memory was read,
 * not every command an agent types. A cube is a hundredth of them, at the mean GB of its pile. To measure
 * again: `bun scripts/site-measures.ts`.
 */
export const COMMANDS_MEASURED = 15919;
export const BIG: readonly Group[] = [
  { cubes: 5, memory: 4.98 },
  { cubes: 5, memory: 3.26 },
];
export const SMALL: readonly Group[] = [
  { cubes: 14, memory: 1.41 },
  { cubes: 76, memory: 0.26 },
];

/** How many cubes the groups hold, and how much memory. */
export const cubesIn = (groups: readonly Group[]): number =>
  groups.reduce((sum, { cubes }) => sum + cubes, 0);
export const memoryIn = (groups: readonly Group[]): number =>
  groups.reduce((sum, { cubes, memory }) => sum + cubes * memory, 0);

/** Every cube of the balance: the biggest, then the others. */
export const MEASURED: readonly Group[] = [...BIG, ...SMALL];

/** The memory of all the cubes: what each share is a part of. */
export const MEMORY_MEASURED = memoryIn(MEASURED);

/** The part of all the measured memory that these groups take, computed from the cubes, never stated. */
export const shareOf = (groups: readonly Group[]): number => memoryIn(groups) / MEMORY_MEASURED;
