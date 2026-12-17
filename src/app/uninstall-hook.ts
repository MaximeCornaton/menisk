import { removeHook } from "../domain/claude-hook.ts";
import { changeClaudeSettings } from "./change-claude-settings.ts";

export const uninstallHook = (path: string) =>
  changeClaudeSettings(path, (settings) => removeHook(settings));
