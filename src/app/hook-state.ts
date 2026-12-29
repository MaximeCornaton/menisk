import { AGENTS, type Agent, hooksFile } from "../adapters/agents/index.ts";
import { readHookFile, viewHookFile } from "../adapters/hook-file.ts";
import { absentProgram, INSTALLER } from "../adapters/installer.ts";
import { hookIn } from "./hook-in.ts";

/** Whether an agent of this machine is asked to queue: `unread` when its file does not say. */
export type AgentHook = { name: string } & (
  | {
      hook: "on";
      /** What the agent still asks of the person before it runs a hook. */
      onceWritten?: string;
      /** Where the hook looks for the program, when it is not there: the hook then passes every command. */
      missingProgram?: string;
    }
  /** Ours is there and the setting `because` turns every hook off. */
  | { hook: "off"; because: string }
  /** `installLeaves`: why `install` would not write the file, when it would not. */
  | { hook: "none"; installLeaves?: string }
  | { hook: "unread" }
);

/**
 * The hook of each agent that has run here, judged as `install` judges it: ours is there when install
 * would have nothing to add.
 */
export const hookStates = (agents: readonly Agent[] = AGENTS): AgentHook[] =>
  agents.flatMap((agent) => {
    const seen = viewHookFile(hooksFile(agent), agent.folder());
    if (seen.kind === "no-agent") return [];
    if (seen.kind === "unread") return [{ name: agent.name, hook: "unread" } as const];
    return [stateOf(agent, seen.settings)];
  });

function stateOf(agent: Agent, settings: unknown): AgentHook {
  const { name, onceWritten } = agent;
  const found = hookIn(agent, settings);
  if (found.status === "unusable") return { name, hook: "unread" };
  if (found.status === "added") {
    const file = readHookFile(hooksFile(agent), agent.folder());
    return { name, hook: "none", ...(file.kind === "left" ? { installLeaves: file.because } : {}) };
  }
  if (found.off) return { name, hook: "off", because: found.off };
  // Only the line written now is known to run the program of the installer: an older one names its own.
  const missingProgram = found.status === "already" ? absentProgram(INSTALLER) : undefined;
  return {
    name,
    hook: "on",
    ...(onceWritten ? { onceWritten } : {}),
    ...(missingProgram ? { missingProgram } : {}),
  };
}
