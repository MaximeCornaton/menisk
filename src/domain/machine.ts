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
/**
 * How many of the heaviest small jobs the lane holds: even the heaviest leaves room for another one, as long as the
 * lane holds two of the lightest.
 */
const HEAVIEST_SMALL_IN_LANE = 2;
/**
 * How many small jobs may run at once on a machine of fewer cores. Their memory is held by what they weigh
 * together, which the lane never exceeds. Measured on 2 cores: a count of 2 left jobs waiting beside free memory.
 */
export const SMALL_COUNT_AT_LEAST = 4;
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
 * programs and waits for them. Measured: 1.6 for a type check with three threads.
 */
const KEPT_BUSY = 2;

export function capacityOf({ memory, cores }: Hardware): Capacity {
  const forLarge = memory * SHARE_OF_LARGE_JOBS;
  const forSmall = (memory - forLarge) * SHARE_OF_SMALL_JOBS;
  const threads = Math.round(Math.sqrt(cores));
  return {
    // As many jobs as fill the cores about once. What they weigh together is what holds most of them back.
    large: { memory: forLarge, jobs: Math.round(cores / Math.min(threads, KEPT_BUSY)) },
    small: {
      memory: forSmall,
      jobs: Math.max(SMALL_COUNT_AT_LEAST, cores),
      // Never more than the lane has: what it promises, the machine has.
      each: Math.min(forSmall, SMALL_AT_MOST, Math.max(LIGHT, forSmall / HEAVIEST_SMALL_IN_LANE)),
    },
    threads,
    // The process that hands them the files takes a thread too.
    workers: Math.max(1, threads - 1),
  };
}
