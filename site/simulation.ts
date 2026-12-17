import { type Capacity, capacityOf, type Hardware } from "../src/domain/machine.ts";
import { admit, laneOf, type WaitingJob } from "../src/domain/queue.ts";
import { type Command, MEMORY } from "./draw/cube.ts";

/** Seconds a command takes, once it has started. */
const LASTS: Record<Command, number> = { build: 95, tsc: 52, vitest: 70, jest: 84, eslint: 38 };
/** Seconds an agent works by itself between two commands. */
const PAUSE = 9;

/** Agents at work, and the commands each one runs, again and again. */
const AGENTS: [folder: string, commands: Command[]][] = [
  ["shop", ["build", "eslint", "jest"]],
  ["mobile", ["tsc", "vitest"]],
  ["blog", ["jest", "build", "tsc"]],
  ["docs", ["eslint", "vitest"]],
];

export interface Job extends WaitingJob {
  command: Command;
}

export interface Agent {
  folder: string;
  state: "thinking" | "waiting" | "running";
  /** Seconds since it is so. */
  since: number;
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

/** Agents on one machine, with the queue itself between them: only the commands are made up. */
export function simulate(hardware: Hardware): Simulation {
  const capacity = capacityOf(hardware);
  let arrived = 0;
  const jobOf = (session: number, command: Command): Job => ({
    id: arrived++,
    command,
    cost: MEMORY[command],
    lane: laneOf(MEMORY[command], capacity),
    session,
    priority: false,
    queuedAt: arrived,
    servedAt: null,
  });
  const agents = AGENTS.map(([folder, [first = "build"]], session): Agent => {
    return { folder, state: "waiting", since: 0, waited: 0, job: jobOf(session, first) };
  });
  const jobsThat = (state: Agent["state"]) =>
    agents.filter((agent) => agent.state === state).map(({ job }) => job);

  function next({ job }: Agent): Command {
    const commands = AGENTS[job.session]?.[1] ?? [];
    return commands[(commands.indexOf(job.command) + 1) % commands.length] ?? "build";
  }

  function step(): void {
    for (const agent of agents) {
      agent.since++;
      if (agent.state === "waiting") agent.waited++;
      else if (agent.state === "running" && agent.since > LASTS[agent.job.command]) {
        Object.assign(agent, { state: "thinking", since: 0 });
      } else if (agent.state === "thinking" && agent.since > PAUSE) {
        const job = jobOf(agent.job.session, next(agent));
        Object.assign(agent, { state: "waiting", since: 0, waited: 0, job });
      }
    }
    for (;;) {
      const started = admit(jobsThat("waiting"), jobsThat("running"), {
        capacity,
        pressure: "normal",
      });
      const agent = agents.find(({ job }) => job === started);
      if (!agent) return;
      Object.assign(agent, { state: "running", since: 0 });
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
