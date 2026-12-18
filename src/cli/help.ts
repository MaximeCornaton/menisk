import { EXPLAIN_HELP } from "./explain.ts";
import type { HelpEntry } from "./help-entry.ts";
import { HISTORY_HELP } from "./history.ts";
import { INSTALL_HELP } from "./install.ts";
import { RUN_HELP } from "./run.ts";
import { STATUS_HELP } from "./status.ts";
import { b, type Doc, type Report, v } from "./terminal/blocks.ts";
import { TOKENS_HELP } from "./tokens.ts";
import { UNINSTALL_HELP } from "./uninstall.ts";
import { UPDATE_HELP } from "./update.ts";
import { versionNumber } from "./version.ts";

/** The commands for a person, by what they are for. */
export const HELP_GROUPS: readonly { title: string; entries: readonly HelpEntry[] }[] = [
  { title: "Look", entries: [STATUS_HELP, HISTORY_HELP, EXPLAIN_HELP, TOKENS_HELP] },
  { title: "Run", entries: [RUN_HELP] },
  { title: "Set up", entries: [INSTALL_HELP, UPDATE_HELP, UNINSTALL_HELP] },
];

export function helpDoc(): Doc {
  return [
    b.summary([
      `menisk ${versionNumber}: a memory-aware queue for the heavy commands of coding agents.`,
    ]),
    ...HELP_GROUPS.flatMap(({ title, entries }) => [
      b.section(title),
      b.facts(
        entries.map(({ name, about, options }) => ({
          label: v.name(name),
          text: [about],
          ...(options ? { detail: [[options]] } : {}),
        })),
      ),
    ]),
    b.legend([
      v.name("menisk hook"),
      " is called by the coding agents, not by you. ",
      v.name("menisk --version"),
      " says which version this is. MENISK_NO_UPDATE_CHECK=1 turns off the daily check for a newer version. NO_COLOR=1 turns off colour.",
    ]),
  ];
}

export const help = (): Report => ({ doc: helpDoc() });
