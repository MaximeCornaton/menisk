// What the measure of the slowdown runs, and in which order: the one home of its points.

/** The commands, each of one project of projects.ts. Two need much memory alone, two little. */
export const COMMANDS = [
  { project: "outline", command: "type-check" },
  { project: "excalidraw", command: "build" },
  { project: "mantine", command: "tests" },
  { project: "excalidraw", command: "tests" },
] as const;

/** One way to run a command: `copies` of it at once, beside a neighbour that holds `heldGib`. */
export interface Point {
  copies: number;
  heldGib: number;
}

export const ALONE: Point = { copies: 1, heldGib: 0 };
export const COPIES = [2, 3, 4];
export const HELD_GIB = [2, 3, 4, 5, 6];
export const MOST_COPIES = Math.max(...COPIES);

const CROWDED: readonly Point[] = [
  ...COPIES.map((copies) => ({ copies, heldGib: 0 })),
  ...HELD_GIB.map((heldGib) => ({ copies: 1, heldGib })),
];

/** By how many places the order moves from a round to the next: prime to the number of points. */
const STEP = 3;

const rotated = <T>(items: readonly T[], by: number): T[] => {
  const at = by % items.length;
  return [...items.slice(at), ...items.slice(0, at)];
};

/** The points of one command in one round, from 1: alone first and last, the others turned, reversed one round in two. */
export function pointsOf(round: number): Point[] {
  const turned = rotated(CROWDED, (round - 1) * STEP);
  return [ALONE, ...(round % 2 === 0 ? turned.reverse() : turned), ALONE];
}

export const commandsOf = (round: number) => rotated(COMMANDS, round - 1);

/** One run of a command, as one line of runs.jsonl keeps it. */
export interface Run {
  /** Wall time, from the start of the point to its end. */
  seconds: number;
  ok: boolean;
  givenUp: boolean;
  cpu: { user: number; system: number } | null;
  peakGib: number;
}

/** What the measure of one point leaves in runs.jsonl: what its reader needs of it. */
export interface Measured extends Point {
  round: number;
  project: string;
  command: string;
  warmup: boolean;
  restGib: number;
  /** Seconds until all the copies ended. */
  makespan: number;
  /** Seconds after which a run was given up. */
  limit: number;
  swappedOutGib: number;
  warningShare: number;
  runs: Run[];
}
