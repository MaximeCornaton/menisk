import { groupedShape } from "../../domain/hook-file.ts";

/**
 * Where Claude Code and Codex read our hook: the group of `PreToolUse` on `Bash`.
 */
export const preToolUseShape = groupedShape({
  event: "PreToolUse",
  tool: "Bash",
  field: "command",
  extra: { timeout: 2 },
});
