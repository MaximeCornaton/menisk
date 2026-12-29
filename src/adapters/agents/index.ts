import type { Agent, AgentRefusals, Question, RulesSource, SessionFacts } from "./agent.ts";
import { CLAUDE_CODE } from "./claude.ts";
import { CODEX } from "./codex.ts";
import { COPILOT } from "./copilot.ts";
import { GEMINI } from "./gemini.ts";
import { together } from "./refusal-files.ts";

export type { Agent, AgentRefusals } from "./agent.ts";
export { hooksFile } from "./agent.ts";

/** One line for each agent: a new one is a file of this folder, and its line here. */
export const AGENTS: readonly Agent[] = [CLAUDE_CODE, CODEX, GEMINI, COPILOT];

/** The agent that recognises what it was sent, and what it asks: never chosen by a flag. */
export function askedBy(
  input: unknown,
  agents: readonly Agent[] = AGENTS,
): { agent: Agent; question: Question } | undefined {
  for (const agent of agents) {
    const question = agent.ask(input);
    if (question) return { agent, question };
  }
  return undefined;
}

/** The sessions the agents say are open, by pid. Never throws. */
export async function openSessions(
  agents: readonly Agent[] = AGENTS,
): Promise<Map<number, SessionFacts>> {
  const open = new Map<number, SessionFacts>();
  for (const agent of agents)
    for (const facts of (await agent.sessions?.()) ?? []) open.set(facts.pid, facts);
  return open;
}

/** The rules of every agent: which one asks is not told apart, since a rule of any of them is one of the person. */
export const refusalsOfAgents = (
  folders: readonly string[],
  agents: readonly RulesSource[] = AGENTS,
): AgentRefusals => together(agents.map((agent) => agent.refusals(folders)));
