import { type Capacity, capacityOf, type Hardware } from "../src/domain/machine.ts";
import type { Used } from "../src/domain/memory.ts";
import { type RunningJob, serve } from "../src/domain/queue.ts";
import { SECOND } from "../src/domain/units.ts";
import { type Command, MEMORY } from "./draw/cube.ts";

import { type Job, jobOf } from "./queue.ts";

/** Seconds a command takes, once it has started. */
const LASTS: Record<Command, number> = { build: 95, tsc: 52, vitest: 70, jest: 84, eslint: 38 };
/** When the browser says nothing of the reader's computer: a common Mac. */
export const USUAL: Hardware = { memory: 16, cores: 10 };

/**
 * An agent at work: the commands it runs, again and again. It asks for its first one once `arrives` seconds have
 * passed, in whole seconds; with none, or 0, it waits for it from the start.
 */
export type Work = [folder: string, commands: Command[], arrives?: number];

const AGENTS: Work[] = [
  ["shop", ["tsc", "build", "jest"]],
  ["mobile", ["eslint", "build"]],
  ["blog", ["vitest", "tsc", "build"]],
  ["docs", ["tsc", "build", "eslint"]],
];

export interface Agent {
  folder: string;
  state: "thinking" | "waiting" | "running";
  /** Seconds since it is so. */
  since: number;
  /** Seconds it thinks before it asks. */
  rest: number;
  /** What it runs or waits for; while it thinks, what it ran last. */
  job: Job;
  /** Seconds the job has waited. */
  waited: number;
}

export interface Simulation {
  capacity: Capacity;
  agents: Agent[];
  /** Lets time pass, in seconds of the agents. */
  advance: (seconds: number) => void;
}

/** What a running job holds: a made-up command takes what it was expected to. */
export const usedBy = ({ cost }: { cost: number }): Used => ({ used: cost, usedComplete: true });

/** The jobs of the agents that are in `state`, in the order of the agents. */
export const jobsThat = (agents: readonly Agent[], state: Agent["state"]): Job[] =>
  agents.filter((agent) => agent.state === state).map(({ job }) => job);

/** Milliseconds since the job of a running agent started, in its own seconds. */
export const ranFor = ({ since }: Agent): number => since * SECOND;

/** The jobs that run, as the queue looks at them: with the time each has run. */
export const runningJobs = (agents: readonly Agent[]): (Job & RunningJob)[] =>
  agents
    .filter((agent) => agent.state === "running")
    .map((agent) => ({ ...agent.job, ran: ranFor(agent) }));

/** Lets a frame of `elapsed` milliseconds pass for the agents, who live `speed` times faster than the reader. */
export const advanceByFrame = (simulation: Simulation, elapsed: number, speed: number): void =>
  simulation.advance((elapsed / SECOND) * speed);

/**
 * Agents on one machine, with the queue itself between them: only the commands are made up. `pause`
 * is the time, in seconds, that an agent works by itself between two commands.
 */
export function simulate(hardware: Hardware, work = AGENTS, pause = 9): Simulation {
  const capacity = capacityOf(hardware, "balanced");
  let arrived = 0;
  const ask = (session: number, command: Command) =>
    jobOf(command, MEMORY[command], arrived++, session);
  const agents = work.map(([folder, commands, arrives = 0], session): Agent => {
    const [first = "build"] = commands;
    const start = { folder, since: 0, rest: arrives, waited: 0 };
    if (arrives === 0) return { ...start, state: "waiting", job: ask(session, first) };
    // One yet to arrive thinks, as after its last command, so that its first one is next.
    return { ...start, state: "thinking", job: ask(session, commands.at(-1) ?? first) };
  });
  function next({ job }: Agent): Command {
    const commands = work[job.session]?.[1] ?? [];
    return commands[(commands.indexOf(job.command) + 1) % commands.length] ?? "build";
  }

  function step(): void {
    for (const agent of agents) {
      agent.since++;
      if (agent.state === "waiting") {
        agent.waited++;
        if (agent.job.refusedFor !== null) agent.job.refusedFor += SECOND;
      } else if (agent.state === "running" && agent.since > LASTS[agent.job.command]) {
        Object.assign(agent, { state: "thinking", since: 0, rest: pause });
      } else if (agent.state === "thinking" && agent.since >= agent.rest) {
        const job = ask(agent.job.session, next(agent));
        Object.assign(agent, { state: "waiting", since: 0, waited: 0, job });
      }
    }
    const { starting: started, dated } = serve(jobsThat(agents, "waiting"), runningJobs(agents), {
      hardware,
      capacity,
      pressure: "normal",
    });
    // The demo keeps what the program writes in its queue: since when a job is refused.
    for (const job of dated) job.refusedFor ??= 0;
    for (const agent of agents) {
      if (started.includes(agent.job)) Object.assign(agent, { state: "running", since: 0 });
    }
  }

  let owed = 0;
  return {
    capacity,
    agents,
    advance(seconds) {
      for (owed += seconds; owed >= 1; owed--) step();
    },
  };
}
