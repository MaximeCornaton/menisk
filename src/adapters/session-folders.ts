/**
 * The folders whose files of an agent may hold rules for a session: each folder it stands in, those above it up to the
 * top of its repository, and the main checkout of that repository. Read from `.git` itself, without git and without
 * the database: the hook asks it.
 */
import { statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { smallFileIfThere } from "./small-file.ts";

const DOT_GIT = ".git";
/** How the file `.git` of a linked worktree or of a submodule names its folder of git. */
const NAMES_GIT_FOLDER = /^gitdir:\s*/;

/** A linked worktree names its folder of git, which names the common one; a submodule has no other checkout. */
function mainOf(top: string, dot: string): string | undefined {
  const textOf = (path: string) => smallFileIfThere(path)?.trim();
  const named = resolve(top, (textOf(dot) ?? "").replace(NAMES_GIT_FOLDER, ""));
  const common = textOf(join(named, "commondir"));
  if (common === undefined) return undefined;
  const shared = resolve(named, common);
  return basename(shared) === DOT_GIT ? dirname(shared) : undefined;
}

/** The folder alone outside of a repository, and when `.git` cannot be read: what stands above is then not its own. */
function foldersOf(start: string): string[] {
  const above = [resolve(start)];
  try {
    for (let at = resolve(start); ; at = dirname(at)) {
      const dot = join(at, DOT_GIT);
      const info = statSync(dot, { throwIfNoEntry: false });
      if (info) {
        const main = info.isFile() ? mainOf(at, dot) : undefined;
        return main ? [...above, main] : above;
      }
      if (dirname(at) === at) return above.slice(0, 1);
      above.push(dirname(at));
    }
  } catch {
    return above.slice(0, 1);
  }
}

export const sessionFolders = (starts: readonly string[]): string[] => [
  ...new Set(starts.filter((start) => start !== "").flatMap(foldersOf)),
];
