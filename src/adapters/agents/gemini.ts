import { homedir } from "node:os";
import { join } from "node:path";
import { groupedShape } from "../../domain/hook-file.ts";
import { isObject } from "../../domain/json.ts";
import { type Agent, rulesLeftBehind } from "./agent.ts";

const FOLDER_VARIABLE = "GEMINI_CLI_HOME";

/**
 * Gemini CLI, from https://geminicli.com/docs/hooks/ : the file is `~/.gemini/settings.json`, the event
 * `BeforeTool`, the shell tool `run_shell_command`, the timeout in milliseconds. A refusal is
 * `{decision: "deny", reason}` and the reason goes to the model. The folder is `GEMINI_CLI_HOME` when set, else the home.
 */
export const GEMINI: Agent = {
  name: "Gemini CLI",
  folderVariable: FOLDER_VARIABLE,
  folder: () => join(process.env[FOLDER_VARIABLE] || homedir(), ".gemini"),
  file: "settings.json",
  shape: groupedShape({
    event: "BeforeTool",
    tool: "run_shell_command",
    field: "command",
    extra: { timeout: 2000 },
  }),
  hooksOff: (settings) =>
    isObject(settings.hooksConfig) && settings.hooksConfig.enabled === false
      ? "hooksConfig.enabled"
      : undefined,
  permissionRules: rulesLeftBehind("Gemini CLI policy rules on shell commands"),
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
