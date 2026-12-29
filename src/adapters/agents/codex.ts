import { homedir } from "node:os";
import { join } from "node:path";
import { type Agent, type AgentRefusals, rulesRead } from "./agent.ts";
import { prefixRules, requiredRules } from "./codex-rules.ts";
import { answerPreToolUse, askPreToolUse } from "./pre-tool-use.ts";
import { preToolUseShape } from "./pre-tool-use-shape.ts";
import { readRefusals, refusalsInFolder, together } from "./refusal-files.ts";

const FOLDER_VARIABLE = "CODEX_HOME";
const codexFolder = () => process.env[FOLDER_VARIABLE] || join(homedir(), ".codex");
const SYSTEM_FOLDER = "/etc/codex";

/**
 * The `rules` of the machine, of the person and of each folder, and what an administrator requires:
 * https://developers.openai.com/codex/rules
 */
export function codexRefusals(folders: readonly string[], system = SYSTEM_FOLDER): AgentRefusals {
  const own = [system, codexFolder()];
  const layers = [...own, ...folders.map((folder) => join(folder, ".codex"))];
  return together([
    ...[...new Set(layers)].map((layer) =>
      refusalsInFolder(join(layer, "rules"), ".rules", prefixRules),
    ),
    ...own.map((layer) => readRefusals(join(layer, "requirements.toml"), requiredRules)),
  ]);
}

/** Codex. The folder is `CODEX_HOME` when set, else `~/.codex`; a new hook runs only once the person trusts it. */
export const CODEX: Agent = {
  name: "Codex",
  shortName: "Codex",
  folderVariable: FOLDER_VARIABLE,
  folder: codexFolder,
  file: "hooks.json",
  shape: preToolUseShape,
  onceWritten: "Codex runs it once you trust it: open /hooks in Codex.",
  permissionRules: rulesRead("Codex rules"),
  refusals: (folders) => codexRefusals(folders),
  processes: /\/codex$/,
  ask: askPreToolUse,
  answer: answerPreToolUse,
};
