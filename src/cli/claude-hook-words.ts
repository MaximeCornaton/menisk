import type { Change } from "../app/change-claude-settings.ts";
import { HOOK_COMMAND, hookEntry } from "../domain/claude-hook.ts";
import { tilde } from "./format.ts";

/** What to add to the settings of Claude Code by hand, on one line. */
export const HOOK_BY_HAND = JSON.stringify({
  hooks: { PreToolUse: [{ matcher: "Bash", hooks: [hookEntry()] }] },
});

/** What to delete by hand. */
export const HOOK_LINE = HOOK_COMMAND;

/** The first line of install and uninstall for what they could not do: the same wherever it came from. */
export function notDone(
  change: Extract<Change<never>, { status: "no-claude" | "left" }>,
  file: string,
  byHand: string,
  nothingToDo: string,
): string {
  if (change.status === "no-claude") return nothingToDo;
  return `Left ${file} as it is, because ${change.because}. ${byHand}`;
}

export const copyKept = (copy: string | undefined, home: string) =>
  copy ? ` (copy kept as ${tilde(copy, home)})` : "";
