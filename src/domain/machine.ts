import type { Mode } from "./mode.ts";

/** What a machine is made of, as its system tells it: a container's limits count, not the hardware under it. */
export interface Hardware {
  /** Memory in GB. */
  memory: number;
  /** Physical cores: two threads of one core do not do the work of two. */
  cores: number;
}

/** What the jobs of one lane may take. */
export interface Share {
  /** GB they may use together. */
  memory: number;
  /** How many may run at once, however little they weigh. */
  jobs: number;
}

/**
 * What the hardware alone decides, the same in every mode: who reads no more cannot take a budget that is not the
 * one in force.
 */
export interface Limits {
  large: Pick<Share, "jobs">;
  small: Share & {
    /** GB one small job needs at most: above, it is a large one. */
    each: number;
  };
  /** Processes a test run may start, each with the whole program in memory. */
  workers: number;
}

/** What a machine can take. Every limit of Menisk is here, and follows from its hardware and its mode. */
export interface Capacity extends Limits {
  large: Share;
}

/** In `balanced`: the rest is for the system, the editors, the agents and the small jobs. */
export const SHARE_OF_LARGE_JOBS = 5 / 8;
/** Of what large jobs leave in `balanced`: in every mode, so that the small lane never gives way to the large one. */
const SHARE_OF_SMALL_JOBS = 1 / 2;
/** Even the heaviest small job leaves room for another one, as long as the lane holds two of the lightest. */
const SMALL_AT_ONCE = 2;
/** GB. However large the machine: the small lane waits for nothing long, so nothing heavy enters it. */
export const SMALL_AT_MOST = 1.5;
/**
 * GB of the lightest command, measured: the default rules give it to every command that is no load. A job
 * that needs no more than this is small wherever the lane can hold it (on a smaller machine the lane is
 * narrower than the job, and the job is large, which is the truth of such a machine). Two jobs share
 * the lane when their weights together fit its memory, as for any small job.
 */
export const LIGHT = 0.5;
/**
 * About how many cores one large job keeps busy, however many threads it may use: it also reads files, starts
 * programs and waits for them. Measured: 1.6 for a type check held to three threads.
 */
const KEPT_BUSY = 2;
/** From two cores on, a long job never keeps every other one waiting by itself, the memory allowing it. */
const LARGE_AT_ONCE = 2;

/** GB the large jobs may book in `balanced`. */
const balancedForLarge = (memory: number): number => memory * SHARE_OF_LARGE_JOBS;

export function limitsOf({ memory, cores }: Hardware): Limits {
  const forSmall = (memory - balancedForLarge(memory)) * SHARE_OF_SMALL_JOBS;
  return {
    // As many jobs as fill the cores about once. What they weigh together is what holds most of them back.
    large: {
      jobs: Math.max(Math.min(cores, LARGE_AT_ONCE), Math.round(cores / KEPT_BUSY)),
    },
    small: {
      memory: forSmall,
      jobs: Math.max(SMALL_AT_ONCE, cores),
      // Never more than the lane has: what it promises, the machine has.
      each: Math.min(forSmall, SMALL_AT_MOST, Math.max(LIGHT, forSmall / SMALL_AT_ONCE)),
    },
    // The process that hands them the files takes a core too.
    workers: Math.max(1, Math.round(Math.sqrt(cores)) - 1),
  };
}

/** The limits of the hardware, and the memory the mode gives the large jobs: `full` is all the small lane leaves. */
export function capacityOf(hardware: Hardware, mode: Mode): Capacity {
  const limits = limitsOf(hardware);
  const memory =
    mode === "full" ? hardware.memory - limits.small.memory : balancedForLarge(hardware.memory);
  // The order of the keys is what `status --json` prints.
  return { ...limits, large: { memory, ...limits.large } };
}
