import { homedir } from "node:os";
import { join } from "node:path";
import type { Agent } from "./agent.ts";
import { answerPreToolUse, askPreToolUse } from "./pre-tool-use.ts";
import { preToolUseShape } from "./pre-tool-use-shape.ts";

/**
 * Claude Code. The folder is `CLAUDE_CONFIG_DIR` when
 * set, else `~/.claude`. Its process is `claude`, or the versioned file of its own updater.
 */
export const CLAUDE_CODE: Agent = {
  name: "Claude Code",
  folder: () => process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"),
  file: "settings.json",
  shape: preToolUseShape,
  runsShOnWindows: true,
  hooksOff: (settings) => (settings.disableAllHooks === true ? "disableAllHooks" : undefined),
  pidVariable: "CLAUDE_PID",
  processes: /\/claude$|\/claude\/versions\/[^/]+$/,
  ask: askPreToolUse,
  answer: answerPreToolUse,
};
