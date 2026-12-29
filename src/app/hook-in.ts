import type { Agent } from "../adapters/agents/index.ts";
import { addHook } from "../domain/hook-file.ts";
import { isObject } from "../domain/json.ts";

/**
 * The hook of `agent` in these settings: what it takes to have it there, and the setting that switches every hook
 * off, when one is set. `install` and `status` ask the same.
 */
export function hookIn(agent: Agent, settings: unknown) {
  const done = addHook(agent.shape, settings);
  if (done.status === "unusable") return done;
  return { ...done, off: isObject(settings) ? agent.hooksOff?.(settings) : undefined };
}
