import { homedir } from "node:os";
import { join } from "node:path";
import { groupedShape } from "../../domain/hook-file.ts";
import { isObject, parseJson } from "../../domain/json.ts";
import { type Agent, type AgentRefusals, rulesUnread } from "./agent.ts";
import { filesIn, leftUnread, readRefusals, together } from "./refusal-files.ts";

const FOLDER_VARIABLE = "GEMINI_CLI_HOME";
const geminiFolder = () => join(process.env[FOLDER_VARIABLE] || homedir(), ".gemini");
export const SYSTEM_FOLDERS = ["/etc/gemini-cli", "/Library/Application Support/GeminiCli"];
const SETTINGS = ["settings.json", "system-defaults.json"];

/**
 * The keys of its settings by which a shell command is refused or asked about, in `tools` and at the top:
 * https://github.com/google-gemini/gemini-cli/blob/main/packages/core/src/policy/config.ts
 */
const TOOLS_KEYS = ["exclude", "core", "confirmationRequired"];
const POLICY_KEYS = ["policyPaths", "adminPolicyPaths"];

/** A settings file is told as not read only when it holds one of these keys. */
function settingsRefusals(text: string, file: string): AgentRefusals {
  const said: unknown = parseJson(text);
  if (!isObject(said)) throw new Error(`not settings: ${file}`);
  const tools = isObject(said.tools) ? said.tools : {};
  const refuses = TOOLS_KEYS.some((key) => key in tools) || POLICY_KEYS.some((key) => key in said);
  return { rules: [], unread: refuses ? [file] : [] };
}

/**
 * Its policy engine has its own language and priorities, which Menisk does not read: its policy files are told as not
 * read, and the settings that send to it. https://geminicli.com/docs/reference/policy-engine/
 */
export function geminiRefusals(
  folders: readonly string[],
  system: readonly string[] = SYSTEM_FOLDERS,
): AgentRefusals {
  const layers = [
    ...new Set([...system, geminiFolder(), ...folders.map((folder) => join(folder, ".gemini"))]),
  ];
  const policies = layers.map((layer) => filesIn(join(layer, "policies"), ".toml"));
  return together([
    ...policies.map(({ unread }) => ({ rules: [], unread })),
    ...layers
      .flatMap((layer) => SETTINGS.map((name) => join(layer, name)))
      .map((file) => readRefusals(file, settingsRefusals)),
    leftUnread(policies.flatMap(({ files }) => files)),
  ]);
}

/**
 * Gemini CLI, from https://geminicli.com/docs/hooks/ : the file is `~/.gemini/settings.json`, the event
 * `BeforeTool`, the shell tool `run_shell_command`, the timeout in milliseconds. A refusal is
 * `{decision: "deny", reason}` and the reason goes to the model. The folder is `GEMINI_CLI_HOME` when set, else the home.
 */
export const GEMINI: Agent = {
  name: "Gemini CLI",
  folderVariable: FOLDER_VARIABLE,
  folder: geminiFolder,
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
  permissionRules: rulesUnread("Gemini CLI policy rules"),
  refusals: (folders) => geminiRefusals(folders),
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
