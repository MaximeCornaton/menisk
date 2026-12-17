import type { Capacity } from "../src/domain/machine.ts";
import { admit, laneOf, type WaitingJob } from "../src/domain/queue.ts";
import type { Command } from "./draw/cube.ts";

export interface Job extends WaitingJob {
  command: Command;
}

/** A command that asks for its turn. `id` grows with the time of arrival. */
export function jobOf(
  command: Command,
  cost: number,
  id: number,
  capacity: Capacity,
  session = id,
): Job {
  const lane = laneOf(cost, capacity);
  return { id, command, cost, lane, session, priority: false, queuedAt: id, servedAt: null };
}

/** The queue itself, not a copy of its rules: what Menisk starts when these arrive on a free machine. */
export function startTogether(
  arrived: readonly Job[],
  capacity: Capacity,
): { running: Job[]; waiting: Job[] } {
  const running: Job[] = [];
  let waiting = [...arrived];
  for (;;) {
    const next = admit(waiting, running, { capacity, pressure: "normal" });
    if (!next) return { running, waiting };
    running.push(next);
    waiting = waiting.filter((job) => job !== next);
  }
}

export const memoryOf = (jobs: readonly Job[]) => jobs.reduce((sum, { cost }) => sum + cost, 0);
