import { homedir } from "node:os";
import { join } from "node:path";
import { flatShape } from "../../domain/hook-file.ts";
import { type Agent, isObject } from "./agent.ts";

/**
 * Cursor, from https://docs.grok.com/build/agents-window/hooks (where cursor.com/docs/hooks leads): the file
 * is `~/.cursor/hooks.json`, a list of entries under `beforeShellExecution`, with `version: 1` on top.
 * It sends `{command, cwd}` and reads `{permission: "deny", agent_message}`; any exit code but 0 and 2
 * lets the command go on, so a failure of Menisk is 1.
 */
export const CURSOR: Agent = {
  name: "Cursor",
  folder: () => join(homedir(), ".cursor"),
  file: "hooks.json",
  shape: flatShape({
    event: "beforeShellExecution",
    field: "command",
    failure: "pass-on-any-failure",
    extra: { timeout: 2 },
    top: { version: 1 },
  }),
  processes: /\/cursor-agent$/,
  ask(input) {
    // Only a shell command is sent to this event, and it is the only one with no tool.
    if (!isObject(input) || typeof input.command !== "string" || "tool_name" in input)
      return undefined;
    return { command: input.command, cwd: typeof input.cwd === "string" ? input.cwd : "" };
  },
  answer: (reason) => ({ permission: "deny", user_message: reason, agent_message: reason }),
};
