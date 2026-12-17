import { homedir } from "node:os";
import { claudeFolder, claudeSettingsPath } from "../adapters/claude-settings.ts";
import { uninstallHook } from "../app/uninstall-hook.ts";
import { noArguments } from "./arguments.ts";
import { copyKept, HOOK_LINE, notDone } from "./claude-hook-words.ts";
import { tilde } from "./format.ts";

export const UNINSTALL_HELP = `menisk uninstall
  Takes the hook of Menisk back out of the settings of Claude Code, after saving a copy. Deletes no program and no data.`;

/** Deletes nothing but its own hook: the program and the data are the person's to delete, and the text says how. */
export function uninstall(args: string[]): string {
  noArguments("uninstall", args);
  const home = homedir();
  const file = tilde(claudeSettingsPath(), home);
  const done = uninstallHook(claudeSettingsPath());
  const first =
    done.status === "no-claude" || done.status === "left"
      ? notDone(
          done,
          file,
          `To take the hook back, delete by hand the entry whose command is: ${HOOK_LINE}`,
          `Claude Code was not found (no ${tilde(claudeFolder(), home)}): there is no hook to take back.`,
        )
      : {
          removed: `Removed the Menisk hook from ${file}${copyKept(done.copy, home)}.`,
          absent: `The Menisk hook was not in ${file}.`,
        }[done.status];
  return [
    first,
    "To delete the program: rm ~/.local/bin/menisk",
    "To delete its queue, history and rules: rm -r ~/.menisk",
  ].join("\n");
}
