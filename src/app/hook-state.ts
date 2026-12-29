import { AGENTS, type Agent, hooksFile } from "../adapters/agents/index.ts";
import { viewHookFile } from "../adapters/hook-file.ts";
import { addHook } from "../domain/hook-file.ts";
import { isObject } from "../domain/json.ts";

/** Whether an agent of this machine is asked to queue: `unread` when its file does not say. */
export type AgentHook = { name: string } & (
  | { hook: "on" | "none" | "unread" }
  /** Ours is there and the setting `because` turns every hook off. */
  | { hook: "off"; because: string }
);

/**
 * The hook of each agent that has run here, judged as `install` judges it: ours is there when install
 * would have nothing to add.
 */
export const hookStates = (agents: readonly Agent[] = AGENTS): AgentHook[] =>
  agents.flatMap((agent) => {
    const seen = viewHookFile(hooksFile(agent), agent.folder());
    return seen.kind === "no-agent" ? [] : [stateOf(agent, seen)];
  });

function stateOf(
  agent: Agent,
  seen: { kind: "unread" } | { kind: "settings"; settings: unknown },
): AgentHook {
  const { name } = agent;
  if (seen.kind === "unread") return { name, hook: "unread" };
  const { status } = addHook(agent.shape, seen.settings);
  if (status === "unusable") return { name, hook: "unread" };
  if (status === "added") return { name, hook: "none" };
  const because = isObject(seen.settings) ? agent.hooksOff?.(seen.settings) : undefined;
  return because ? { name, hook: "off", because } : { name, hook: "on" };
}
