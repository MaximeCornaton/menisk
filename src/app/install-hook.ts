import { type Agent, hooksFile } from "../adapters/agents/index.ts";
import { addHook } from "../domain/hook-file.ts";
import { changeHookFile } from "./change-hook-file.ts";

export const installHook = (agent: Agent) =>
  changeHookFile(hooksFile(agent), agent.folder(), (settings) => addHook(agent.shape, settings));
