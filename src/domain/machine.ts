import type { Mode } from "./mode.ts";

/** What a machine is made of, as its system tells it: a container's limits count, not the hardware under it. */
export interface Hardware {
  /** Memory in GB. */
  memory: number;
  /** Physical cores: two threads of one core do not do the work of two. */
  cores: number;
}

/**
 * The share of the memory of the machine that the jobs may book, by mode: in `balanced`, the rest is for the system,
 * the editors and the agents.
 */
export const SHARE_BOOKED: Record<Mode, number> = { balanced: 0.85, full: 1 };
/** The share of the memory of the machine that may be booked while its system says it is short of memory. */
export const SHARE_BOOKED_WHEN_SHORT = 1 / 2;
/** Even on one core, a long job never keeps every other one waiting by itself, the memory allowing it. */
const AT_LEAST_AT_ONCE = 2;
/**
 * GB of the lightest command, measured: the default rules give it to every command that is no load. A job that needs
 * no more than this is never worth queuing.
 */
export const LIGHT = 0.5;
/** Of the memory of the machine: what a job needs more than to be worth queuing (`worthQueuing`). */
const SHARE_WORTH_QUEUING = 3 / 32;
/** GB. However large the machine: a job that needs more than this is worth queuing. */
export const QUEUE_FROM_AT_MOST = 1.5;

/**
 * What the hardware alone decides, the same in every mode: who reads no more cannot take a budget that is not the
 * one in force.
 */
export interface Limits {
  /** How many jobs may run at once, however little they weigh. */
  jobs: number;
  /** GB a job needs more than to be worth sending to the queue. Admission never reads it. */
  queueFrom: number;
  /** Processes a test run may start, each with the whole program in memory. */
  workers: number;
}

/** What a machine can take. Every limit of Menisk is here, and follows from its hardware and its mode. */
export interface Capacity extends Limits {
  /** GB the jobs may book together. */
  memory: number;
}

export function limitsOf({ memory, cores }: Hardware): Limits {
  return {
    jobs: Math.max(AT_LEAST_AT_ONCE, cores),
    queueFrom: Math.min(QUEUE_FROM_AT_MOST, Math.max(LIGHT, memory * SHARE_WORTH_QUEUING)),
    // The process that hands them the files takes a core too.
    workers: Math.max(1, Math.round(Math.sqrt(cores)) - 1),
  };
}

/** The limits of the hardware, and the memory the mode lets the jobs book. */
export function capacityOf(hardware: Hardware, mode: Mode): Capacity {
  // The order of the keys is what `status --json` prints.
  return { memory: hardware.memory * SHARE_BOOKED[mode], ...limitsOf(hardware) };
}

/** Whether a job needs enough memory to be worth a place in the queue: below, a command runs at once. */
export const worthQueuing = (cost: number, { queueFrom }: Pick<Limits, "queueFrom">): boolean =>
  cost > queueFrom;
