import type { Agent } from "./agent.ts";
import { CLAUDE_CODE } from "./claude.ts";
import { CODEX } from "./codex.ts";
import { COPILOT } from "./copilot.ts";
import { CURSOR } from "./cursor.ts";
import { GEMINI } from "./gemini.ts";

export type { Agent, Question } from "./agent.ts";
export { hooksFile } from "./agent.ts";

/** One line for each agent: a new one is a file of this folder, and its line here. */
export const AGENTS: readonly Agent[] = [CLAUDE_CODE, CODEX, GEMINI, CURSOR, COPILOT];
