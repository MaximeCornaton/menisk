/** How the strategies of the agents read their files of rules: what is not understood is told, and forbids nothing. */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { readIfThere } from "../file-system-error.ts";
import type { AgentRefusals } from "./agent.ts";

/** A file of rules is a few thousand bytes: a larger one is not read. */
const MOST_BYTES = 4 * 1024 * 1024;
const BYTE_ORDER_MARK = "\uFEFF";

export const NO_REFUSALS: AgentRefusals = { rules: [], unread: [] };

export const together = (all: readonly AgentRefusals[]): AgentRefusals => ({
  rules: all.flatMap(({ rules }) => rules),
  unread: [...new Set(all.flatMap(({ unread }) => unread))],
});

/** The text of a plain file, undefined when nothing is there; a pipe would block the hook. */
function textOf(path: string): string | undefined {
  return readIfThere(path, (file) => {
    const info = statSync(file);
    if (!info.isFile() || info.size > MOST_BYTES) throw new Error(`not a file of rules: ${file}`);
    return readFileSync(file, "utf8");
  });
}

/** What one file holds, read by `parse`, which throws on a file it does not understand. */
export function readRefusals(
  path: string,
  parse: (text: string, path: string) => AgentRefusals,
): AgentRefusals {
  try {
    const text = textOf(path)?.replace(BYTE_ORDER_MARK, "") ?? "";
    return text.trim() === "" ? NO_REFUSALS : parse(text, path);
  } catch {
    return { rules: [], unread: [path] };
  }
}

/** The files of a folder that end with `ending`; a folder that cannot be listed is told as not read. */
export function filesIn(folder: string, ending: string): { files: string[]; unread: string[] } {
  try {
    const names = readIfThere(folder, (path) => readdirSync(path)) ?? [];
    const files = names.filter((name) => name.endsWith(ending)).map((name) => join(folder, name));
    return { files, unread: [] };
  } catch {
    return { files: [], unread: [folder] };
  }
}

export function refusalsInFolder(
  folder: string,
  ending: string,
  parse: (text: string, path: string) => AgentRefusals,
): AgentRefusals {
  const { files, unread } = filesIn(folder, ending);
  return together([{ rules: [], unread }, ...files.map((file) => readRefusals(file, parse))]);
}

/** Rules that Menisk does not read: the files are told as such when they are there. */
export function leftUnread(files: readonly string[]): AgentRefusals {
  return {
    rules: [],
    unread: files.filter((file) => {
      try {
        return readIfThere(file, statSync) !== undefined;
      } catch {
        return true;
      }
    }),
  };
}
