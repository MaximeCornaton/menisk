import type { Agent, Question } from "./agent.ts";
import { CLAUDE_CODE } from "./claude.ts";
import { CODEX } from "./codex.ts";
import { COPILOT } from "./copilot.ts";
import { GEMINI } from "./gemini.ts";

export type { Agent } from "./agent.ts";
export { hooksFile } from "./agent.ts";

/** The agents a system can set up: on Windows, those whose hook line runs there. */
export const forSystem = (agents: readonly Agent[], platform: string): readonly Agent[] =>
  agents.filter((agent) => platform !== "win32" || agent.runsShOnWindows);

/** One line for each agent: a new one is a file of this folder, and its line here. */
export const EVERY_AGENT: readonly Agent[] = [CLAUDE_CODE, CODEX, GEMINI, COPILOT];

/** The agents that get the hook on this system: all of them, but on Windows. Every agent is still known by its process. */
export const AGENTS: readonly Agent[] = forSystem(EVERY_AGENT, process.platform);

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
