// Measures again what the balance of the site draws: `bun scripts/site-measures.ts [queue.db]` prints the measured
// part of site/measured.ts from the history of a queue, this machine's by default. The queue is opened read only, and
// nothing but totals is printed. Not part of the program.

import { Database, SQLiteError } from "bun:sqlite";
import { existsSync } from "node:fs";
import { type Group, PARTS } from "../site/measured.ts";
import { recentSql } from "../src/adapters/queue/queue-schema.ts";
import { meniskFile } from "../src/cli/menisk-file.ts";
import { ACT_WAITS } from "../src/domain/acts.ts";
import { Refusal, refusing } from "./refusal.ts";

/** The GB of a cube is kept to this many decimals. */
const DECIMALS = 2;

/** A command of the history: GB at its peak, and when it was written (epoch milliseconds). */
export interface Run {
  peak: number;
  at: number;
}

/**
 * The commands of the history of a queue that showed a peak, up to `now`: a row dated ahead is of a wrong clock. The
 * file is opened `readonly`, for one statement: it is never written, and its lock is held for that statement only.
 * The connection of the program is not used, since it opens to write.
 */
export function runsIn(path: string, now: number): Run[] {
  // Bun takes an empty or blank path for a database in memory, which it then refuses with no `SQLiteError`.
  if (!existsSync(path))
    throw new Refusal("the queue cannot be read: there is no file at its path");
  try {
    const db = new Database(path, { readonly: true, strict: true });
    try {
      db.run(`pragma busy_timeout = ${ACT_WAITS.history.wait}`);
      return db
        .query<Run, [number, number]>(
          `select peak, at from history where peak is not null and ${recentSql("at", "?1", "?2")}`,
        )
        .all(0, now);
    } finally {
      db.close();
    }
  } catch (error) {
    if (!(error instanceof SQLiteError)) throw error;
    throw new Refusal(`the queue cannot be read: ${error.message}`);
  }
}

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
const meanOf = (values: readonly number[]) => sum(values) / values.length;

/** The mean GB of each hundredth of the commands, from the biggest: what the piles are cut from. */
export function hundredthsOf(peaks: readonly number[]): number[] {
  if (peaks.length < PARTS)
    throw new Refusal(`${peaks.length} commands with a peak: ${PARTS} are needed`);
  const sorted = [...peaks].sort((a, b) => b - a);
  const cut = (part: number) => Math.round((part * sorted.length) / PARTS);
  return Array.from({ length: PARTS }, (_, part) => meanOf(sorted.slice(cut(part), cut(part + 1))));
}

/** The fewest of the first cubes that hold half of the memory of them all or more, and the others. */
function halves(cubes: readonly number[]): [readonly number[], readonly number[]] {
  const half = sum(cubes) / 2;
  let held = 0;
  let cut = 0;
  while (held < half) held += cubes[cut++] ?? half;
  return [cubes.slice(0, cut), cubes.slice(cut)];
}

const groupOf = (cubes: readonly number[]): Group => ({
  cubes: cubes.length,
  memory: Number(meanOf(cubes).toFixed(DECIMALS)),
});

/**
 * The cubes of the balance, from the hundredths, biggest first, by one rule said twice over: the commands that take
 * half the memory are the big ones and the others the small ones, and each side is cut the same way into two piles
 * of like cubes.
 */
export function sidesOfBalance(hundredths: readonly number[]): { big: Group[]; small: Group[] } {
  const piles = (side: readonly number[]) =>
    halves(side)
      .filter((pile) => pile.length > 0)
      .map(groupOf);
  const [big, small] = halves(hundredths);
  return { big: piles(big), small: piles(small) };
}

/** A day as the comment of the figures says it, in UTC. */
const dayOfRun = (at: number) => new Date(at).toISOString().slice(0, "0000-00-00".length);

const source = (name: string, groups: readonly Group[]) =>
  [
    `export const ${name}: readonly Group[] = [`,
    ...groups.map(({ cubes, memory }) => `  { cubes: ${cubes}, memory: ${memory} },`),
    "];",
  ].join("\n");

/** The measured part of site/measured.ts, as it is written there. */
export function measuredSource(runs: readonly Run[]): string {
  const { big, small } = sidesOfBalance(hundredthsOf(runs.map(({ peak }) => peak)));
  const times = runs.map(({ at }) => at);
  const [first, last] = [
    times.reduce((a, b) => Math.min(a, b)),
    times.reduce((a, b) => Math.max(a, b)),
  ];
  return [
    "/**",
    ` * Measured on one Mac from ${dayOfRun(first)} to ${dayOfRun(last)} (UTC): the commands run through Menisk whose memory was read,`,
    " * not every command an agent types. A cube is a hundredth of them, at the mean GB of its pile. To measure",
    " * again: `bun scripts/site-measures.ts`.",
    " */",
    `export const COMMANDS_MEASURED = ${runs.length};`,
    source("BIG", big),
    source("SMALL", small),
  ].join("\n");
}

if (import.meta.main) {
  await refusing(() => {
    const path = process.argv[2] ?? meniskFile("queue.db");
    console.log(measuredSource(runsIn(path, Date.now())));
  });
}
