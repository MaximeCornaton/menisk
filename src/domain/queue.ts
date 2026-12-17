/** The variable that names its job to whatever the job starts. */
export const JOB_VARIABLE = "MENISK_JOB";

/** A small job needs so little memory that it may start beside a large one. */
export const LANES = ["small", "large"] as const;
export type Lane = (typeof LANES)[number];

export interface Job {
  /** Grows with the time of arrival. */
  id: number;
  /** Memory in GB. */
  cost: number;
}

export interface WaitingJob extends Job {
  session: number;
  priority: boolean;
  /** Epoch milliseconds. */
  queuedAt: number;
  /** When this job's lane last started a job of the same session, null if it never did. */
  servedAt: number | null;
}

/** What macOS says of its own memory. */
export type Pressure = "normal" | "warning" | "critical";

export interface Machine {
  /** Memory in GB. */
  memory: number;
  pressure: Pressure;
}

/** GB left to the system, the editors, the agents and the small jobs. */
const KEPT_FREE = 6;
/** The most a small job needs, in GB. */
const SMALL_MEMORY = 1.5;
/** Small jobs are counted, not weighed: together they stay well within what is kept free. */
export const SMALL_JOBS = 2;

/** The lane of a job is not declared, it follows from the memory it needs. */
export function laneOf(cost: number): Lane {
  return cost <= SMALL_MEMORY ? "small" : "large";
}

/** The memory large jobs may use together, in GB. */
export function budgetOf(machine: Machine): number {
  return machine.memory - KEPT_FREE;
}

/**
 * The order in which one lane serves its jobs: priority jobs, then sessions in turns. The first job
 * of every session comes before the second one of any, the session served longest ago first. One
 * never served counts as served when its job arrived: before it, new sessions would pass for ever.
 */
export function inOrder<J extends WaitingJob>(waiting: readonly J[]): J[] {
  const seen = new Map<number, number>();
  return [...waiting]
    .sort(byPriorityThenAge)
    .map((job) => {
      const turn = seen.get(job.session) ?? 0;
      seen.set(job.session, turn + 1);
      return { job, turn };
    })
    .sort(
      (a, b) =>
        Number(b.job.priority) - Number(a.job.priority) ||
        a.turn - b.turn ||
        lastServed(a.job) - lastServed(b.job) ||
        a.job.id - b.job.id,
    )
    .map(({ job }) => job);
}

function byPriorityThenAge(a: WaitingJob, b: WaitingJob): number {
  return Number(b.priority) - Number(a.priority) || a.id - b.id;
}

function lastServed(job: WaitingJob): number {
  return job.servedAt ?? job.queuedAt;
}

/**
 * The one job that may start now. Only the head of a lane may, so a large job is never overtaken
 * for ever by others that fit; the lanes do not wait for each other. When one place is left for
 * both, the priority job has it, then the oldest: a stream of small jobs never holds a large one.
 */
export function admit<J extends WaitingJob>(
  waiting: readonly J[],
  running: readonly Job[],
  machine: Machine,
): J | undefined {
  if (machine.pressure === "critical" && running.length > 0) return undefined;
  return LANES.flatMap((lane) => inOrder(inLane(waiting, lane)).slice(0, 1))
    .sort(byPriorityThenAge)
    .find((head) => fits(head, running, machine));
}

export function inLane<J extends Job>(jobs: readonly J[], lane: Lane): J[] {
  return jobs.filter((job) => laneOf(job.cost) === lane);
}

function fits(job: Job, running: readonly Job[], machine: Machine): boolean {
  const lane = laneOf(job.cost);
  const beside = inLane(running, lane);
  if (lane === "small") return beside.length < SMALL_JOBS;
  // Alone, a job always fits: one that needs more than the budget would otherwise never run.
  if (beside.length === 0) return true;
  const together = beside.reduce((sum, other) => sum + other.cost, job.cost);
  return machine.pressure === "normal" && together <= budgetOf(machine);
}
