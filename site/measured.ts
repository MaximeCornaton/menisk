/**
 * What the page says it measured: the memory of real commands of AI agents, on one Mac. The balance draws it, "Your
 * memory" shows the share its cubes take, the footer says how many commands it rests on. This file is its one home.
 */

/** Cubes of the balance that stand for commands of about the same memory. */
export interface Group {
  cubes: number;
  /** GB of each, on average. */
  memory: number;
  /** How the drawing stacks them: one on top of the other, this many high. */
  rows: number;
}

/** How many commands were measured. */
export const COMMANDS_MEASURED = 4042;

/** The measured commands, summed up as cubes: the biggest few, then all the others. */
export const BIG: readonly Group[] = [
  { cubes: 1, memory: 7.1, rows: 1 },
  { cubes: 1, memory: 4.1, rows: 1 },
  { cubes: 3, memory: 1.9, rows: 2 },
];
export const SMALL: readonly Group[] = [
  { cubes: 11, memory: 0.83, rows: 3 },
  { cubes: 84, memory: 0.09, rows: 7 },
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
