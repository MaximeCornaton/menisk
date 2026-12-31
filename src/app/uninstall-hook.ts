import { type Agent, hooksFile } from "../adapters/agents/index.ts";
import { copiesOf } from "../adapters/hook-file.ts";
import { holdsOnlyTop, removeHook } from "../domain/hook-file.ts";
import { changeHookFile } from "./change-hook-file.ts";

/**
 * A file that Menisk made goes whole once it holds nothing of anyone else's. It made the file that only it
 * writes, and one with no copy beside it: install copies a file that is there before it changes it.
 */
export const uninstallHook = (agent: Agent) =>
  changeHookFile(hooksFile(agent), agent.folder(), (settings) => {
    const done = removeHook(agent.shape, settings);
    if (done.status === "unusable") return done;
    return {
      settings: done.settings,
      said: { status: done.status },
      erase:
        done.status === "removed" &&
        holdsOnlyTop(agent.shape, done.settings) &&
        (agent.own === true || copiesOf(hooksFile(agent)).length === 0),
    };
  });
