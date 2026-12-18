import { isObject } from "../../domain/json.ts";
import type { Question } from "./agent.ts";

/**
 * What Claude Code and Codex send before a tool, and how they read a refusal: `PreToolUse`, the tool `Bash`,
 * the command in `tool_input` (Codex also sends the patches it applies, with the patch in `command`: only
 * `Bash` is a shell command). This file imports nothing but what reading needs: `menisk hook` loads it first,
 * on every command, and the other agents only when it does not recognise the question.
 */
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
