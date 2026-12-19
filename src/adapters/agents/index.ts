import type { Dialect } from "../../domain/dialect.ts";
import type { Agent, Question } from "./agent.ts";
import { CLAUDE_CODE } from "./claude.ts";
import { CODEX } from "./codex.ts";
import { COPILOT } from "./copilot.ts";
import { GEMINI } from "./gemini.ts";

export type { Agent } from "./agent.ts";
export { hooksFile } from "./agent.ts";

/** The agents a system can set up: where the hook line is not read by `sh`, those whose hook line runs there anyway. Pure: the dialect is told. */
export const forSystem = (agents: readonly Agent[], { shellHooks }: Dialect): readonly Agent[] =>
  agents.filter((agent) => shellHooks || agent.runsShOnWindows);

/** One line for each agent: a new one is a file of this folder, and its line here. */
export const EVERY_AGENT: readonly Agent[] = [CLAUDE_CODE, CODEX, GEMINI, COPILOT];

/** The agent that recognises what it was sent, and what it asks: never chosen by a flag. */
export function askedBy(
  input: unknown,
  agents: readonly Agent[] = EVERY_AGENT,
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
  agents: readonly Agent[] = EVERY_AGENT,
): Promise<string | undefined> {
  for (const agent of agents) {
    const name = await agent.sessionName?.(pid);
    if (name) return name;
  }
  return undefined;
}
