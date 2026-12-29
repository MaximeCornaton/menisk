import { type Agent, hooksFile } from "../adapters/agents/index.ts";
import { changeHookFile } from "./change-hook-file.ts";
import { hookIn } from "./hook-in.ts";

/** `off` is the setting of the agent that turns every hook off, when it is set: ours is there and does not run. */
export const installHook = (agent: Agent) =>
  changeHookFile(hooksFile(agent), agent.folder(), (settings) => {
    const done = hookIn(agent, settings);
    if (done.status === "unusable") return done;
    return { settings: done.settings, said: { status: done.status, off: done.off } };
  });
