import { homedir } from "node:os";
import { join } from "node:path";
import { type Agent, rulesLeftBehind } from "./agent.ts";
import { answerPreToolUse, askPreToolUse } from "./pre-tool-use.ts";
import { preToolUseShape } from "./pre-tool-use-shape.ts";

/** Codex. The folder is `CODEX_HOME` when set, else `~/.codex`; a new hook runs only once the person trusts it. */
export const CODEX: Agent = {
  name: "Codex",
  folder: () => process.env.CODEX_HOME || join(homedir(), ".codex"),
  file: "hooks.json",
  shape: preToolUseShape,
  onceWritten: "Codex runs it once you trust it: open /hooks in Codex.",
  permissionRules: rulesLeftBehind("Codex rules"),
  processes: /\/codex$/,
  ask: askPreToolUse,
  answer: answerPreToolUse,
};
