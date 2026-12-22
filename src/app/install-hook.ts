import { type Agent, hooksFile } from "../adapters/agents/index.ts";
import { addHook } from "../domain/hook-file.ts";
import { isObject } from "../domain/json.ts";
import { changeHookFile } from "./change-hook-file.ts";

/** `off` is the setting of the agent that turns every hook off, when it is set: ours is there and does not run. */
export const installHook = (agent: Agent) =>
  changeHookFile(hooksFile(agent), agent.folder(), (settings) => {
    const done = addHook(agent.shape, settings);
    if (done.status === "unusable") return done;
    const off = isObject(settings) ? agent.hooksOff?.(settings) : undefined;
    return { settings: done.settings, said: { status: done.status, off } };
  });
