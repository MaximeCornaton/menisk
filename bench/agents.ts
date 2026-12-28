// What the agents ask, fixed by the seed: each works in its own copy of one project and runs each of its commands
// once, one after the other, as an agent does. A pure plan: no machine in it.

import type { Command, Project } from "./projects.ts";
import { seeded, shuffled } from "./random.ts";

/** Seconds over which the agents start. */
const START_WINDOW = 20;
/** The least and most seconds an agent thinks or writes between two commands. */
const PAUSE = { least: 2, most: 15 };

export interface Step {
  command: Command;
  /** Seconds after the end of the command before (after the start, for the first) at which it is asked. */
  after: number;
}

export interface Agent {
  number: number;
  project: Project;
  steps: readonly Step[];
}

export function agentsOf(projects: readonly Project[], count: number, seed: number): Agent[] {
  const random = seeded(seed);
  const order = shuffled(projects, random);
  return Array.from({ length: count }, (_, number) => {
    const project = order[number % order.length];
    if (!project) throw new Error("no project");
    const steps = shuffled(project.commands, random).map((command, n) => ({
      command,
      after:
        n === 0 ? random() * START_WINDOW : PAUSE.least + random() * (PAUSE.most - PAUSE.least),
    }));
    return { number, project, steps };
  });
}
