import { homedir } from "node:os";
import { join } from "node:path";
import { claudeFolder, claudeSettingsPath } from "../adapters/claude-settings.ts";
import { installHook } from "../app/install-hook.ts";
import { noArguments } from "./arguments.ts";
import { copyKept, HOOK_BY_HAND, notDone } from "./claude-hook-words.ts";
import { tilde } from "./format.ts";

export const INSTALL_HELP = `menisk install
  Adds the hook of Menisk to the settings of Claude Code, after saving a copy of them. Run twice, it changes nothing.`;

/** Three lines: what was done, whether menisk is in the PATH, one command to try. */
export function install(args: string[]): string {
  noArguments("install", args);
  const home = homedir();
  const path = claudeSettingsPath();
  const file = tilde(path, home);
  const done = installHook(path);
  const first =
    done.status === "no-claude" || done.status === "left"
      ? notDone(
          done,
          file,
          `To use the hook, add this to it by hand: ${HOOK_BY_HAND}`,
          `Claude Code was not found (no ${tilde(claudeFolder(), home)}), so no hook was added. The queue works without it; run menisk install again once Claude Code is there.`,
        )
      : {
          added: `Added the Menisk hook to ${file}${copyKept(done.copy, home)}.`,
          updated: `Updated the Menisk hook in ${file}${copyKept(done.copy, home)}.`,
          already: `The Menisk hook is already in ${file}.`,
        }[done.status] +
        (done.hooksOff
          ? " Your settings turn every hook off (disableAllHooks): it will not run until you turn them on."
          : "");
  const inPath = (process.env.PATH ?? "").split(":").includes(join(home, ".local", "bin"));
  return [
    first,
    inPath
      ? "~/.local/bin is in your PATH."
      : '~/.local/bin is not in your PATH: add this to your shell profile: export PATH="$HOME/.local/bin:$PATH"',
    `Try: ${inPath ? "menisk" : "~/.local/bin/menisk"} status`,
  ].join("\n");
}
