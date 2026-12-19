import { AGENTS } from "../adapters/agents/index.ts";
import { namedProcesses } from "../adapters/processes.ts";
import { agentAbove } from "../domain/session.ts";

/**
 * The process of the coding agent this command runs under, undefined when a person typed it. An agent that gives
 * its pid to its commands is believed; else the nearest agent above, which throws `NoAnswer` when the
 * system does not list its processes.
 */
export function agentOfThisCommand(): number | undefined {
  for (const { pidVariable } of AGENTS) {
    const given = Number(pidVariable && process.env[pidVariable]);
    if (given > 0) return given;
  }
  return agentAbove(namedProcesses(), process.ppid, (path) =>
    AGENTS.some((agent) => agent.processes.test(path)),
  );
}
