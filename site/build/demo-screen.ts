// The screen of `menisk status --live` over the agents of the site's simulation: an adapter from what the simulation
// holds to what a reading of the queue gives. The queue is decided by the program's own rules (`serve`, through the
// simulation and `viewOf`) and each command is classed by its own (`ruleFor`): nothing is decided here.

import type { SessionFacts } from "../../src/adapters/agents/agent.ts";
import type { FinishedStep } from "../../src/adapters/queue-store.ts";
import { viewOf } from "../../src/app/queue-status.ts";
import { groupBySession } from "../../src/app/session-view.ts";
import type { ScreenData } from "../../src/cli/status-threads.ts";
import type { Reading } from "../../src/domain/awake.ts";
import { ruleFor } from "../../src/domain/classify.ts";
import { NormalLine } from "../../src/domain/command-line.ts";
import type { Hardware } from "../../src/domain/machine.ts";
import { SECOND } from "../../src/domain/units.ts";
import { type Command, TYPED } from "../draw/cube.ts";
import { type Agent, simulate, type Work } from "../simulation.ts";

/** The time of the first reading: any one, and always the same. */
const EPOCH = 1_800_000_000_000;
/** Where the agents work: a folder that holds nothing a rule would ask of. */
const NOWHERE = {
  repository: undefined,
  folder: "",
  place: { isFolder: () => false, repositoryHas: () => false, nearestText: () => undefined },
};

/** The class the program gives a command of the page. */
function classOf(command: Command): { class: string; timeout: number } {
  const { rule } = ruleFor(NormalLine.of(TYPED[command].split(" ")), [], NOWHERE);
  return rule;
}

export interface Recorded {
  /** What changes when a job arrives, starts or ends: two equal moments tell the same story. */
  moment: string;
  data: ScreenData;
}

/**
 * Factory: the agents of `work` on a machine, read one second of theirs at a time. It keeps what the simulation
 * forgets and the screen shows: the jobs that ended.
 */
export function recordedScreen(hardware: Hardware, work: Work[]) {
  const simulation = simulate(hardware, work);
  const finished = new Map<number, FinishedStep[]>();
  let seconds = 0;

  const sessionOf = ({ job }: Agent) => job.session + 1;
  const at = (ago: number): Reading => {
    const wall = EPOCH + (seconds - ago) * SECOND;
    return { wall, awake: wall - EPOCH, local: wall - EPOCH };
  };

  function read(): Recorded {
    const now = at(0);
    const stored = (agent: Agent, queued: Reading) => {
      const { job } = agent;
      const { class: name, timeout } = classOf(job.command);
      return {
        ...job,
        pid: job.id,
        born: "",
        session: sessionOf(agent),
        class: name,
        task: TYPED[job.command],
        commandId: job.command,
        line: TYPED[job.command],
        folder: agent.folder,
        content: null,
        defaultCost: job.cost,
        weight: job.cost,
        timeout,
        queuedAt: queued.wall,
        queuedAwake: queued.awake,
        command: null,
        container: null,
      };
    };
    // By id, as the store gives its jobs: the order of the bar, of its key and so of their colours.
    const thatAre = (state: Agent["state"]) =>
      simulation.agents
        .filter((agent) => agent.state === state)
        .sort((one, other) => one.job.id - other.job.id);
    const running = thatAre("running").map((agent) => {
      const started = at(agent.since);
      return {
        ...stored(agent, at(agent.since + agent.waited)),
        startedAt: started.wall,
        startedAwake: started.awake,
      };
    });
    const waiting = thatAre("waiting").map((agent) => ({
      ...stored(agent, at(agent.waited)),
      startedAt: null,
      startedAwake: null,
    }));
    // A made-up command takes what it was expected to.
    const view = viewOf(
      { waiting, running, now },
      { capacity: simulation.capacity, pressure: "normal" },
      hardware,
      (job) => ({ used: job.cost, usedComplete: true }),
    );
    const inLanes = view.status.lanes.flatMap(({ lane, running }) =>
      running.map((job) => ({ ...job, lane, counted: true, stranded: null })),
    );
    const seen = {
      ...view,
      now,
      // What lives is one list for all the lanes.
      running: running.flatMap(({ pid }) => inLanes.filter((job) => job.pid === pid)),
      finished,
    };
    const open = new Map<number, SessionFacts>(
      simulation.agents.map((agent) => [
        sessionOf(agent),
        { pid: sessionOf(agent), name: agent.folder },
      ]),
    );
    return {
      moment: simulation.agents.map(({ state, job }) => `${state} ${job.id}`).join(),
      data: { view: seen, sessions: groupBySession(seen, open) },
    };
  }

  return {
    read,
    /** Lets one second of the agents pass. */
    advance(): void {
      const before = simulation.agents.map(({ state, since }) => ({ state, since }));
      simulation.advance(1);
      seconds++;
      for (const [index, agent] of simulation.agents.entries()) {
        const was = before[index];
        if (was?.state !== "running" || agent.state === "running") continue;
        const ran = (was.since + 1) * SECOND;
        const step: FinishedStep = {
          class: classOf(agent.job.command).class,
          outcome: "passed",
          ran: { wall: ran, awake: ran },
          at: at(0).wall,
        };
        finished.set(sessionOf(agent), [step, ...(finished.get(sessionOf(agent)) ?? [])]);
      }
    },
  };
}
