import type { Agent, Question } from "./agent.ts";
import { CLAUDE_CODE } from "./claude.ts";
import { CODEX } from "./codex.ts";
import { COPILOT } from "./copilot.ts";
import { GEMINI } from "./gemini.ts";

export type { Agent } from "./agent.ts";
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

/** What an agent calls the session of this pid, when one of them knows. Never throws. */
export async function sessionName(
  pid: number,
  agents: readonly Agent[] = AGENTS,
): Promise<string | undefined> {
  for (const agent of agents) {
    const name = await agent.sessionName?.(pid);
    if (name) return name;
  }
  return undefined;
}
