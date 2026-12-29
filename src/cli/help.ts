import { EXPLAIN_HELP } from "./explain.ts";
import type { HelpEntry } from "./help-entry.ts";
import { HISTORY_HELP } from "./history.ts";
import { HOOK_HELP } from "./hook.ts";
import { INSTALL_HELP } from "./install.ts";
import { MODE_HELP } from "./mode.ts";
import { RUN_HELP } from "./run.ts";
import { STATUS_HELP } from "./status.ts";
import { b, type Doc, type Fact, type Report, v } from "./terminal/blocks.ts";
import { TOKENS_HELP } from "./tokens.ts";
import { UNINSTALL_HELP } from "./uninstall.ts";
import { UPDATE_HELP } from "./update.ts";
import { VERSION_HELP, versionNumber } from "./version.ts";

/** The commands for a person, by what they are for. */
export const HELP_GROUPS: readonly { title: string; entries: readonly HelpEntry[] }[] = [
  { title: "Look", entries: [STATUS_HELP, HISTORY_HELP, EXPLAIN_HELP, TOKENS_HELP] },
  { title: "Run", entries: [RUN_HELP] },
  { title: "Set up", entries: [INSTALL_HELP, MODE_HELP, UPDATE_HELP, UNINSTALL_HELP] },
  { title: "Other", entries: [HOOK_HELP, VERSION_HELP] },
];

const factOf = (label: string, { about, options }: HelpEntry): Fact => ({
  label: v.name(label),
  text: [about],
  ...(options ? { detail: [[options]] } : {}),
});

/** The help of this program; a test gives it a fixed version so its picture does not change with each release. */
export function helpDoc(version: string = versionNumber): Doc {
  return [
    b.summary([`menisk ${version}: a memory-aware queue for the heavy commands of coding agents.`]),
    ...HELP_GROUPS.flatMap(({ title, entries }) => [
      b.section(title),
      b.facts(entries.map((each) => factOf(each.name, each))),
    ]),
    b.note([
      "MENISK_NO_UPDATE_CHECK=1 turns off the daily check for a newer version. NO_COLOR=1 turns off colour.",
    ]),
  ];
}

export const help = (): Report => ({ doc: helpDoc() });

/** What `menisk <name> --help` answers: the entry of that command, or the whole help for a name that has none. */
export function commandHelp(name: string): Report {
  const found = HELP_GROUPS.flatMap(({ entries }) => entries).find((each) => each.name === name);
  return found ? { doc: [b.facts([factOf(`menisk ${name}`, found)])] } : help();
}
