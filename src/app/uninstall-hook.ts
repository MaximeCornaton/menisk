import { type Agent, hooksFile } from "../adapters/agents/index.ts";
import { holdsOnlyTop, removeHook } from "../domain/hook-file.ts";
import { changeHookFile } from "./change-hook-file.ts";

/** A file that is Menisk's own goes whole once it holds nothing of anyone else's. */
export const uninstallHook = (agent: Agent) =>
  changeHookFile(hooksFile(agent), agent.folder(), (settings) => {
    const done = removeHook(agent.shape, settings);
    if (done.status !== "removed") return done;
    return { ...done, erase: agent.own === true && holdsOnlyTop(agent.shape, done.settings) };
  });
