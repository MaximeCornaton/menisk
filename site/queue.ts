import type { WaitingJob } from "../src/domain/queue.ts";
import type { Command } from "./draw/cube.ts";

export interface Job extends WaitingJob {
  command: Command;
}

/** A command that asks for its turn. `id` grows with the time of arrival. */
export function jobOf(command: Command, cost: number, id: number, session = id): Job {
  return {
    id,
    command,
    cost,
    session,
    priority: false,
    // The demo serves in the order of arrival.
    servedAt: id,
    refusedFor: null,
  };
}

export const memoryOf = (jobs: readonly Job[]) => jobs.reduce((sum, { cost }) => sum + cost, 0);
