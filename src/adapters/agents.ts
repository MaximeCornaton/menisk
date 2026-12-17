import { homedir } from "node:os";
import { join } from "node:path";
import { claudeFolder } from "./claude-settings.ts";

/**
 * A coding agent that has hooks. Their files hold the same group (`hooks.PreToolUse`), so what differs
 * is only where the file is and what the person still has to do.
 */
export interface Agent {
  name: string;
  /** Its folder, which exists once the agent has run. */
  folder: () => string;
  /** The file of the person's hooks, in `folder`. */
  file: string;
  /** What the person must still do for the hook to run, when the agent asks for it. */
  afterInstall?: string;
  /** Its hooks run in Git Bash on Windows, where the sh line of Menisk holds. Without it, no hook is added there. */
  runsShOnWindows?: true;
  /** Its settings may turn every hook off with `disableAllHooks`. */
  disableAllHooks?: true;
}

const CLAUDE_CODE: Agent = {
  name: "Claude Code",
  folder: claudeFolder,
  file: "settings.json",
  disableAllHooks: true,
  runsShOnWindows: true,
};

/** The folder is `CODEX_HOME` when set, else `~/.codex`; a new hook runs only once the person trusts it. */
const CODEX: Agent = {
  name: "Codex",
  folder: () => process.env.CODEX_HOME || join(homedir(), ".codex"),
  file: "hooks.json",
  afterInstall: "Codex runs it once you trust it: open /hooks in Codex.",
};

/** On Windows only the agents whose hooks run an sh line: the others would be given a line their shell cannot read. */
export const forSystem = (agents: readonly Agent[], platform: string): readonly Agent[] =>
  agents.filter((agent) => platform !== "win32" || agent.runsShOnWindows);

export const AGENTS: readonly Agent[] = forSystem([CLAUDE_CODE, CODEX], process.platform);

export const hooksFile = (agent: Agent) => join(agent.folder(), agent.file);
