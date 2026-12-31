import { existsSync, lstatSync, readFileSync, readlinkSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { succeeded } from "../domain/exit-codes.ts";
import type { Where } from "../domain/rule.ts";
import { SECOND } from "../domain/units.ts";
import { hash } from "./hash.ts";
import { within } from "./within.ts";

/** Above this, reading the files costs more than it saves. */
const MOST_FILES = 200;
/**
 * Milliseconds git has to answer: a job holds its place while it asks. The slowest answer seen on a loaded machine took
 * under 2 seconds, so one that takes this long does not come.
 */
const LONGEST_ANSWER = 30 * SECOND;
/** The header line of `git status` that names the commit. */
const COMMIT = "# branch.oid ";
const NO_COMMIT = "(initial)";

/** The folder a command runs in. */
interface Folder extends Where {
  /** The top of its worktree, undefined outside of a repository. */
  top: string | undefined;
}

/** What a check says something about: a command, on one state of the files, in one worktree. */
export interface Content {
  key: string;
  /** For a person: the commit, and whether the files differ from it. */
  name: string;
}

export async function readFolder(path: string, limit = LONGEST_ANSWER): Promise<Folder> {
  const answer = await git(
    path,
    limit,
    ...["rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir"],
    "--show-prefix",
  );
  const [top, repository, inside = ""] = answer?.split("\n") ?? [];
  return {
    top,
    repository,
    folder: top === undefined ? path : inside,
    place: {
      isFolder: (name) => isFolder(resolve(path, name)),
      repositoryHas: (name) => top !== undefined && existsSync(join(top, name)),
    },
  };
}

/**
 * The worktree is part of the key: what git does not hold (installed packages, generated files) differs from one to the
 * next at the same commit, so a check says something of the worktree it ran in and of no other. It is known by its
 * path, `top`, as git spells it (`Folder`): the same folder spelled otherwise would be another key.
 *
 * Undefined when the files cannot be told: no commit yet, too many of them changed, one that cannot
 * be read, or another repository inside this one that is not at the commit this one names.
 */
export async function contentOf(
  task: string,
  top: string,
  limit = LONGEST_ANSWER,
): Promise<Content | undefined> {
  const status = await git(
    top,
    limit,
    ...["status", "--porcelain=v2", "--branch", "-z"],
    ...["--untracked-files=all", "--ignore-submodules=none", "--no-renames"],
  );
  const lines = status?.split("\0") ?? [];
  const commit = lines.find((line) => line.startsWith(COMMIT))?.slice(COMMIT.length);
  const changes = lines.filter((line) => line !== "" && !line.startsWith("#"));
  if (commit === undefined || commit === NO_COMMIT) return undefined;
  if (changes.length > MOST_FILES || changes.some(hidesFiles)) return undefined;

  const files: (string | Buffer)[] = [];
  for (const change of changes) {
    const file = fileAt(join(top, pathOf(change)));
    if (!file) return undefined;
    files.push(change, ...file);
  }
  const state = changes.length === 0 ? "clean" : `working copy ${hash(...files).slice(0, 8)}`;
  return { key: hash(task, top, commit, ...files), name: `${commit.slice(0, 10)}, ${state}` };
}

/**
 * A line of `git status --porcelain=v2`: `? <path>` for an untracked file, else fields and a path:
 * 8 of them when it changed (`1 ...`), 10 when a merge left it in conflict (`u ...`).
 */
function pathOf(change: string): string {
  const fields = { "?": 1, "1": 8, u: 10 }[change[0] ?? ""];
  if (fields === undefined) throw new Error(`unknown line of git status: ${change}`);
  return change.split(" ").slice(fields).join(" ");
}

/**
 * Another repository, whose own files git does not list: untracked (it ends with a slash), or a
 * submodule (`S...` in the third field) with another commit, changes or new files.
 */
function hidesFiles(change: string): boolean {
  if (change.startsWith("?")) return change.endsWith("/");
  return /^\S+ \S+ S(?!\.\.\.)/.test(change);
}

/**
 * The variables that point git at a repository, as `git rev-parse --local-env-vars` lists them, cleared for
 * every question: git finds the repository of the folder it is given, whatever the environment of the person says.
 */
export const REPOSITORY_VARIABLES = [
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_CONFIG",
  "GIT_CONFIG_PARAMETERS",
  "GIT_CONFIG_COUNT",
  "GIT_OBJECT_DIRECTORY",
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_IMPLICIT_WORK_TREE",
  "GIT_GRAFT_FILE",
  "GIT_INDEX_FILE",
  "GIT_NO_REPLACE_OBJECTS",
  "GIT_REPLACE_REF_BASE",
  "GIT_PREFIX",
  "GIT_INTERNAL_SUPER_PREFIX",
  "GIT_SHALLOW_FILE",
  "GIT_COMMON_DIR",
] as const;

const NO_FIXED_REPOSITORY = Object.fromEntries(
  REPOSITORY_VARIABLES.map((name) => [name, undefined]),
);

/**
 * A folder that only looks like a bare repository (`HEAD`, `config`, `objects` and `refs` can be committed) is not
 * one: its `config` names programs that git runs. Worktrees and submodules are read as before, and a git that does not
 * know the setting ignores it.
 */
const NO_PLANTED_REPOSITORY = ["-c", "safe.bareRepository=explicit"] as const;

/**
 * Git reads the files itself, whatever its settings say: a watcher (`core.fsmonitor`) that never answers holds git for
 * ever, and one that misses a change would let a pass answer for files that nobody checked.
 */
const NO_WATCHER = ["-c", "core.fsmonitor=false"] as const;

/**
 * Undefined when git gives no answer: it refuses, there is none on this machine, someone stopped it, its answer was
 * not whole within the limit, or it said nothing, since every question asked here has an answer. A folder is then read
 * as one outside of a repository, and files as ones that cannot be told: the command runs, and no pass is kept.
 * Takes no lock: other agents work in the same repository.
 */
async function git(folder: string, limit: number, ...args: string[]): Promise<string | undefined> {
  let child: Bun.Subprocess<"ignore", "pipe", "ignore">;
  try {
    child = Bun.spawn(
      [
        "git",
        "--no-optional-locks",
        ...NO_PLANTED_REPOSITORY,
        ...NO_WATCHER,
        "-C",
        folder,
        ...args,
      ],
      {
        env: { ...process.env, ...NO_FIXED_REPOSITORY },
        stdin: "ignore",
        stdout: "pipe",
        stderr: "ignore",
      },
    );
  } catch {
    return undefined;
  }
  const reader = child.stdout.getReader();
  // Read while git runs, since a long answer fills its pipe. One limit for both: a child of git can hold the pipe open
  // long after it, and the reading left open would hold this process.
  const ended = await within(limit, Promise.all([textOf(reader), child.exited]));
  if (ended === undefined) {
    child.kill("SIGKILL");
    await reader.cancel();
    return undefined;
  }
  const [answer, code] = ended;
  return succeeded(code) && answer !== "" ? answer : undefined;
}

/** All that is read until the end, or until the reader is cancelled. */
async function textOf(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<string> {
  const decoder = new TextDecoder();
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    text += decoder.decode(value, { stream: true });
  }
}

/** Its mode and what it holds, undefined when it is not for us to read or leaves meanwhile. */
function fileAt(path: string): (string | Buffer)[] | undefined {
  try {
    const file = lstatSync(path, { throwIfNoEntry: false });
    if (!file) return ["gone"];
    if (file.isSymbolicLink()) return ["link", readlinkSync(path)];
    return [file.mode.toString(8), file.isFile() ? readFileSync(path) : ""];
  } catch {
    return undefined;
  }
}

/** Any word of a command may be asked about, even one that cannot be a path. */
function isFolder(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}
