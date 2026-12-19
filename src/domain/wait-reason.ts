import { admit, inLane, inOrder, type Job, LANES, type Machine, type WaitingJob } from "./queue.ts";

/** Why a job is not started now. Only what `admit` itself refuses on: never a guess. */
export type WaitReason =
  /** The machine is out of memory: a job starts only when none runs. */
  | { why: "out of memory" }
  /** The machine is short of memory: large jobs run one at a time. */
  | { why: "short of memory" }
  /** As many jobs run in its lane as it takes at once. */
  | { why: "at once"; jobs: number }
  /** Its lane holds `gb` GB too little for it beside what runs and what starts before it. */
  | { why: "memory"; gb: number };

/**
 * For the first job of each lane that `admit` does not start, why. The jobs before it in its lane start at the
 * next turn and count as running: that is what `admit` weighs it against. A job after the first one is not given a
 * reason, since it would wait for that one in any case. `tests/domain/wait-reason.test.ts` checks that this
 * names exactly the first job that `admit` leaves.
 */
export function waitReasons(
  waiting: readonly WaitingJob[],
  running: readonly Job[],
  machine: Machine,
): Map<number, WaitReason> {
  const starting = new Set(admit(waiting, running, machine).map((job) => job.id));
  const reasons = new Map<number, WaitReason>();
  for (const lane of LANES) {
    const order = inOrder(inLane(waiting, lane));
    const at = order.findIndex((job) => !starting.has(job.id));
    const blocked = order[at];
    if (!blocked) continue;
    const reason = reasonOf(blocked, [...running, ...order.slice(0, at)], machine);
    if (reason) reasons.set(blocked.id, reason);
  }
  return reasons;
}

function reasonOf(
  job: Job,
  before: readonly Job[],
  { capacity, pressure }: Machine,
): WaitReason | undefined {
  if (pressure === "critical") return { why: "out of memory" };
  const { memory, jobs } = capacity[job.lane];
  const beside = inLane(before, job.lane);
  if (beside.length === 0) return undefined;
  if (job.lane === "large" && pressure !== "normal") return { why: "short of memory" };
  if (beside.length >= jobs) return { why: "at once", jobs };
  const together = beside.reduce((sum, other) => sum + other.cost, job.cost);
  return together > memory ? { why: "memory", gb: together - memory } : undefined;
}
