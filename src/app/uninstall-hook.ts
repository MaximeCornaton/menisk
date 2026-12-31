import { type Agent, hooksFile } from "../adapters/agents/index.ts";
import { holdsOnlyTop, removeHook } from "../domain/hook-file.ts";
import { changeHookFile } from "./change-hook-file.ts";

/** A file that is Menisk's own goes whole once it holds nothing of anyone else's. */
export const uninstallHook = (agent: Agent) =>
  changeHookFile(hooksFile(agent), agent.folder(), (settings) => {
    const done = removeHook(agent.shape, settings);
    if (done.status === "unusable") return done;
    return {
      settings: done.settings,
      said: { status: done.status },
      erase:
        done.status === "removed" && agent.own === true && holdsOnlyTop(agent.shape, done.settings),
    };
  });
