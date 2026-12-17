import { groupedShape } from "../../domain/hook-file.ts";
import { isObject, type Question } from "./agent.ts";

/**
 * Claude Code and Codex speak the same way: `PreToolUse`, the tool `Bash`, the command in `tool_input`
 * (Codex also sends the patches it applies, with the patch in `command`: only `Bash` is a shell command).
 * A command passes on any exit code but 2, so a failure of Menisk is 1.
 */
export const preToolUseShape = groupedShape({
  event: "PreToolUse",
  tool: "Bash",
  field: "command",
  failure: "pass-on-any-failure",
  extra: { timeout: 2 },
});

export function askPreToolUse(input: unknown): Question | undefined {
  if (!isObject(input) || !isObject(input.tool_input)) return undefined;
  if (input.hook_event_name !== undefined && input.hook_event_name !== "PreToolUse")
    return undefined;
  const { tool_name, tool_input, cwd } = input;
  if (tool_name !== undefined && tool_name !== "Bash") return { command: undefined, cwd: "" };
  const { command } = tool_input;
  return {
    command: typeof command === "string" ? command : undefined,
    cwd: typeof cwd === "string" ? cwd : "",
  };
}

export const answerPreToolUse = (reason: string) => ({
  hookSpecificOutput: {
    hookEventName: "PreToolUse",
    permissionDecision: "deny",
    permissionDecisionReason: reason,
  },
});
