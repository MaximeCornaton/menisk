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

/** What a machine can take. Every limit of Menisk is here, and follows from its hardware. */
export interface Capacity {
  large: Share;
  small: Share & {
    /** GB one small job needs at most: above, it is a large one. */
    each: number;
  };
  /** Threads one job may use. */
  threads: number;
  /** Processes a test run may start, each with the whole program in memory. */
  workers: number;
}

/** The rest is for the system, the editors, the agents and the small jobs. */
const SHARE_OF_LARGE_JOBS = 5 / 8;
/** Of what large jobs leave. */
const SHARE_OF_SMALL_JOBS = 1 / 2;
/** Even the heaviest small job leaves room for another one, as long as the lane is wide enough for the lightest. */
const SMALL_AT_ONCE = 2;
/** However large the machine: the small lane waits for nothing long, so nothing heavy enters it. */
const SMALL_AT_MOST = 1.5;
/**
 * GB of the lightest command, measured: the default rules give it to every command that is no load. A job
 * that needs no more than this is small wherever the lane can hold it (from a memory of 8/3 GB: below, the
 * lane is narrower than the job, and the job is large, which is the truth of such a machine). The lane
 * never takes less than it, so on a smaller machine than 16/3 GB the lane holds it one at a time.
 */
export const LIGHT = 0.5;

export function capacityOf({ memory, cores }: Hardware): Capacity {
  const forLarge = memory * SHARE_OF_LARGE_JOBS;
  const forSmall = (memory - forLarge) * SHARE_OF_SMALL_JOBS;
  // About as many jobs as each has threads, so that together they fill the cores once.
  const threads = Math.round(Math.sqrt(cores));
  return {
    large: { memory: forLarge, jobs: Math.round(cores / threads) },
    small: {
      memory: forSmall,
      jobs: Math.max(SMALL_AT_ONCE, cores),
      // Never more than the lane has: what it promises, the machine has.
      each: Math.min(forSmall, SMALL_AT_MOST, Math.max(LIGHT, forSmall / SMALL_AT_ONCE)),
    },
    threads,
    // The process that hands them the files takes a thread too.
    workers: Math.max(1, threads - 1),
  };
}
