import { addHook } from "../domain/claude-hook.ts";
import { changeClaudeSettings } from "./change-claude-settings.ts";

export const installHook = (path: string, command: string) =>
  changeClaudeSettings(path, (settings) => addHook(settings, command));
