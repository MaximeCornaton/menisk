import { homedir } from "node:os";
import { join } from "node:path";
import { groupedShape } from "../../domain/hook-file.ts";
import { type Agent, isObject } from "./agent.ts";

/**
 * Gemini CLI, from https://geminicli.com/docs/hooks/ : the file is `~/.gemini/settings.json`, the event
 * `BeforeTool`, the shell tool `run_shell_command`, the timeout in milliseconds. A refusal is
 * `{decision: "deny", reason}` and the reason goes to the model. Any other exit code than 2 is a warning
 * and the command goes on, so a failure of Menisk is 1.
 */
export const GEMINI: Agent = {
  name: "Gemini CLI",
  folder: () => join(homedir(), ".gemini"),
  file: "settings.json",
  shape: groupedShape({
    event: "BeforeTool",
    tool: "run_shell_command",
    field: "command",
    failure: "pass-on-any-failure",
    extra: { timeout: 2000 },
  }),
  processes: /\/gemini$/,
  ask(input) {
    if (!isObject(input) || input.hook_event_name !== "BeforeTool") return undefined;
    const { tool_name, tool_input, cwd } = input;
    const command = isObject(tool_input) ? tool_input.command : undefined;
    return {
      command:
        tool_name === "run_shell_command" && typeof command === "string" ? command : undefined,
      cwd: typeof cwd === "string" ? cwd : "",
    };
  },
  answer: (reason) => ({ decision: "deny", reason }),
};
