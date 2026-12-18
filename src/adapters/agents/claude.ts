import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Agent } from "./agent.ts";
import { answerPreToolUse, askPreToolUse } from "./pre-tool-use.ts";
import { preToolUseShape } from "./pre-tool-use-shape.ts";

function claudeFolder(): string {
  return process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
}

/** Claude Code writes `sessions/<pid>.json` for each session that runs, with the name it shows. As observed. */
function sessionNameOf(file: string): string | undefined {
  try {
    const { name } = JSON.parse(readFileSync(file, "utf8")) as { name?: unknown };
    return typeof name === "string" && name.trim() ? name.trim() : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Claude Code. The folder is `CLAUDE_CONFIG_DIR` when
 * set, else `~/.claude`. Its process is `claude`, or the versioned file of its own updater.
 */
export const CLAUDE_CODE: Agent = {
  name: "Claude Code",
  folder: claudeFolder,
  file: "settings.json",
  shape: preToolUseShape,
  hooksOff: (settings) => (settings.disableAllHooks === true ? "disableAllHooks" : undefined),
  pidVariable: "CLAUDE_PID",
  sessionName: (pid) => sessionNameOf(join(claudeFolder(), "sessions", `${pid}.json`)),
  processes: /\/claude$|\/claude\/versions\/[^/]+$/,
  ask: askPreToolUse,
  answer: answerPreToolUse,
};
