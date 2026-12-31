// What the measure of the slowdown runs, and in which order: the one home of its points.

/**
 * The commands, each of one project of projects.ts. Two need much memory alone, two little. `copies`: how many run at
 * once. Four only of the lightest: round 1 took 80 minutes, and the heavy ones are given up from three.
 */
export const COMMANDS = [
  { project: "outline", command: "type-check", copies: [2, 3] },
  { project: "excalidraw", command: "build", copies: [2, 3] },
  { project: "mantine", command: "tests", copies: [2, 3] },
  { project: "excalidraw", command: "tests", copies: [2, 3, 4] },
] as const;

/** One way to run a command: `copies` of it at once, beside a neighbour that holds `heldGib`. */
export interface Point {
  copies: number;
  heldGib: number;
}

export const ALONE: Point = { copies: 1, heldGib: 0 };

/** What the neighbour holds: this in every round, and one of the two pairs, odd rounds the first. */
const HELD_EVERY_ROUND = 3;
const HELD_ONE_ROUND_IN_TWO = [
  [2, 5],
  [4, 6],
] as const;

const rotated = <T>(items: readonly T[], by: number): T[] => {
  const at = by % items.length;
  return [...items.slice(at), ...items.slice(0, at)];
};

/** The points of one command in one round, from 1: alone first and last, the others turned, reversed one round in two. */
export function pointsOf(round: number, copies: readonly number[]): Point[] {
  const even = round % 2 === 0;
  const held = [HELD_EVERY_ROUND, ...HELD_ONE_ROUND_IN_TWO[even ? 1 : 0]];
  const crowded = [
    ...copies.map((n) => ({ copies: n, heldGib: 0 })),
    ...held.map((heldGib) => ({ copies: 1, heldGib })),
  ];
  const turned = rotated(crowded, round - 1);
  return [ALONE, ...(even ? turned.reverse() : turned), ALONE];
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
