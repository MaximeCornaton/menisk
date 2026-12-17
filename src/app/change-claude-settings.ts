import { readClaudeSettings, writeClaudeSettings } from "../adapters/claude-settings.ts";
import type { Settings, Unusable } from "../domain/claude-hook.ts";

/** What became of the settings; `copy` is the one kept before a change, none when there was nothing to keep. */
export type Change<Status extends string> =
  | { status: Status; copy: string | undefined }
  | { status: "no-claude" }
  | { status: "left"; because: "link" | "not-json" | "unusable" };

/** Applies one edit of the settings. An edit that returns the settings it was given changes nothing: no write, no copy. */
export function changeClaudeSettings<Status extends string>(
  path: string,
  edit: (settings: unknown) => { status: Status; settings: Settings } | Unusable,
): Change<Status> {
  const found = readClaudeSettings(path);
  if (found.kind === "no-claude") return { status: "no-claude" };
  if (found.kind !== "readable") return { status: "left", because: found.kind };
  const edited = edit(found.settings);
  if (!("settings" in edited)) return { status: "left", because: "unusable" };
  const copy =
    edited.settings === found.settings
      ? undefined
      : writeClaudeSettings(path, edited.settings, found.file);
  return { status: edited.status, copy };
}
