import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Agent } from "./agents.ts";
import { LOG_TAIL, type Starter } from "./contenders.ts";
import type { Launch } from "./launch.ts";
import type { Asked, Outcome } from "./result.ts";
import { watch } from "./sensors.ts";
import { median } from "./stats.ts";

/** A command that does not end well is asked again, as an agent does, this many times in all. */
const ATTEMPTS = 3;
/** Milliseconds after which a run is given up. */
const RUN_LIMIT = 20 * 60_000;

/** What an agent asks, as the machine runs it. */
export type ToLaunch = (agent: Agent, step: Agent["steps"][number], log: string) => Launch;

/** Lets every agent work through its plan and measures until the last is done. */
export async function replay(
  agents: readonly Agent[],
  toLaunch: ToLaunch,
  start: Starter,
  logs: string,
): Promise<Omit<Outcome, "contender" | "os" | "case" | "round">> {
  const stop = new AbortController();
  const limit = setTimeout(() => stop.abort(), RUN_LIMIT);
  const stopWatching = watch();
  const began = performance.now();
  const seconds = () => (performance.now() - began) / 1000;
  const commands: Asked[] = [];
  const work = async (agent: Agent) => {
    for (const step of agent.steps) {
      await Bun.sleep(step.after * 1000);
      // A run given up asks no more: a command never asked has no wait to report.
      if (stop.signal.aborted) return;
      const asked = seconds();
      const log = join(logs, `agent-${agent.number}.log`);
      let lost = 0;
      let killed = 0;
      let ok = false;
      while (!ok && lost < ATTEMPTS && !stop.signal.aborted) {
        const end = await start(toLaunch(agent, step, log), stop.signal);
        ok = end.ok;
        if (ok) break;
        lost++;
        if (end.killed) killed++;
        // Why it was lost, in the log of the run.
        console.log(
          `lost: ${agent.project.name} ${step.command.name}${end.killed ? ", killed" : ""}`,
        );
        console.log(readFileSync(log, "utf8").slice(-LOG_TAIL));
      }
      const ended = seconds();
      // Said as it happens: a job that is cut keeps what was done.
      console.log(
        `done: agent ${agent.number} ${agent.project.name} ${step.command.name}, ${(ended - asked).toFixed(0)} s`,
      );
      commands.push({
        agent: agent.number,
        project: agent.project.name,
        command: step.command.name,
        small: step.command.small,
        asked,
        ended,
        lost,
        killed,
        ok,
      });
    }
  };
  await Promise.all(agents.map(work));
  clearTimeout(limit);
  const waits = (small: boolean) =>
    commands.filter((c) => c.small === small).map((c) => c.ended - c.asked);
  const memory = stopWatching();
  return {
    total: Math.max(...commands.map(({ ended }) => ended)),
    smallMedian: median(waits(true)),
    smallWorst: Math.max(...waits(true)),
    largeMedian: median(waits(false)),
    lost: commands.reduce((sum, c) => sum + c.lost, 0),
    killed: commands.reduce((sum, c) => sum + c.killed, 0),
    unfinished:
      agents.reduce((sum, agent) => sum + agent.steps.length, 0) -
      commands.filter((c) => c.ok).length,
    commands,
    ...memory,
  };
}
