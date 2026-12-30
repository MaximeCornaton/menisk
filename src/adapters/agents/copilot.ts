import { homedir } from "node:os";
import { join } from "node:path";
import { flatShape } from "../../domain/hook-file.ts";
import { isObject, parseJson } from "../../domain/json.ts";
import { type Agent, rulesUnread } from "./agent.ts";
import { NO_REFUSALS } from "./refusal-files.ts";

const FOLDER_VARIABLE = "COPILOT_HOME";

/**
 * GitHub Copilot CLI, from https://docs.github.com/en/copilot/reference/hooks-reference : it reads every
 * `*.json` of `~/.copilot/hooks/` (`COPILOT_HOME` replaces `~/.copilot`), so the hook has a file of its own
 * and no file of the person is touched. The event is `preToolUse`, the shell tool `bash`, and a refusal is
 * `{permissionDecision: "deny", permissionDecisionReason}`. A command hook that fails, with any exit code
 * (2 too), refuses the tool: the line of every agent ends `|| exit 0` for that reason.
 */
export const COPILOT: Agent = {
  name: "GitHub Copilot CLI",
  shortName: "Copilot",
  folderVariable: FOLDER_VARIABLE,
  folder: () => process.env[FOLDER_VARIABLE] || join(homedir(), ".copilot"),
  file: join("hooks", "menisk.json"),
  shape: flatShape({
    event: "preToolUse",
    field: "bash",
    extra: { type: "command", timeoutSec: 2 },
    top: { version: 1 },
  }),
  own: true,
  permissionRules: rulesUnread("GitHub Copilot CLI tool rules"),
  // Its rules are options of its command line (`--deny-tool`), which no hook is told.
  refusals: () => NO_REFUSALS,
  hooksOff: (settings) => (settings.disableAllHooks === true ? "disableAllHooks" : undefined),
  processes: /\/copilot$/,
  ask(input) {
    if (!isObject(input) || typeof input.toolName !== "string") return undefined;
    const args = typeof input.toolArgs === "string" ? parse(input.toolArgs) : input.toolArgs;
    const command = isObject(args) ? args.command : undefined;
    return {
      command: input.toolName === "bash" && typeof command === "string" ? command : undefined,
      cwd: typeof input.cwd === "string" ? input.cwd : "",
    };
  },
  answer: (reason) => ({ permissionDecision: "deny", permissionDecisionReason: reason }),
};

function parse(text: string): unknown {
  try {
    return parseJson(text);
  } catch {
    return undefined;
  }
}
