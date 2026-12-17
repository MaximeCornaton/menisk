/** What a machine is made of, as its system tells it: a container's limits count, not the hardware under it. */
export interface Hardware {
  /** Memory in GB. */
  memory: number;
  /** Physical cores: two threads of one core do not do the work of two. */
  cores: number;
}

/** What a machine can take. Every limit of Menisk is here, and follows from its hardware. */
export interface Capacity {
  /** Large jobs are weighed. */
  large: {
    /** GB they may use together. */
    memory: number;
    /** How many may run at once, however little they weigh. */
    jobs: number;
  };
  /** Small jobs are counted. */
  small: {
    /** GB one of them needs at most. */
    memory: number;
    jobs: number;
  };
  /** Threads one job may use. */
  threads: number;
  /** Processes a test run may start, each with the whole program in memory. */
  workers: number;
}

/** The rest is for the system, the editors, the agents and the small jobs. */
const SHARE_OF_LARGE_JOBS = 5 / 8;
/** Two small jobs at once take half of what large ones leave. */
const SHARE_OF_A_SMALL_JOB = 1 / 4;
/** However large the machine: they are not weighed, so they stay light. */
const SMALL_AT_MOST = 1.5;

export function capacityOf({ memory, cores }: Hardware): Capacity {
  const forLarge = memory * SHARE_OF_LARGE_JOBS;
  // About as many jobs as each has threads, so that together they fill the cores once.
  const threads = Math.round(Math.sqrt(cores));
  return {
    large: { memory: forLarge, jobs: Math.round(cores / threads) },
    small: {
      memory: Math.min(SMALL_AT_MOST, (memory - forLarge) * SHARE_OF_A_SMALL_JOB),
      jobs: Math.max(2, Math.floor(cores / 5)),
    },
    threads,
    // The process that hands them the files takes a thread too.
    workers: Math.max(1, threads - 1),
  };
}
