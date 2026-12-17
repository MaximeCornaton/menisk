import { type Agent, hooksFile } from "../adapters/agents/index.ts";
import { removeHook } from "../domain/hook-file.ts";
import { changeHookFile } from "./change-hook-file.ts";

export const uninstallHook = (agent: Agent) =>
  changeHookFile(hooksFile(agent), agent.folder(), (settings) => removeHook(agent.shape, settings));
