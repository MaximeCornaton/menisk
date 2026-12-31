// The copy of an installed project that one agent works in: a worktree, so that Menisk shares its history as between
// the worktrees of a person. The one home of where projects and copies are.
import { dlopen, FFIType } from "bun:ffi";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { Project } from "./projects.ts";

export const installed = (root: string, project: Project) => join(root, "projects", project.name);

const copiesOf = (root: string) => join(root, "copies");

const git = (folder: string, ...args: string[]) =>
  execFileSync("git", ["-C", folder, ...args], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });

/** Copies one entry the install made, a file or a whole tree, to a path that is not there yet. */
type Copy = (from: string, to: string, shared: boolean) => void;

/** APFS clones a whole tree in one call, where `cp -c` takes minutes to clone the same packages file by file. */
function cloneTree(): Copy {
  const { symbols } = dlopen("libSystem.B.dylib", {
    clonefile: { args: [FFIType.cstring, FFIType.cstring, FFIType.i32], returns: FFIType.i32 },
  });
  return (from, to) => {
    if (symbols.clonefile(Buffer.from(`${from}\0`), Buffer.from(`${to}\0`), 0) !== 0) {
      throw new Error(`cannot clone ${from}`);
    }
  };
}

/** Installed packages are shared by hard links: no command writes into one. What the install built is copied. */
const linkOrCopy: Copy = (from, to, shared) => {
  execFileSync("cp", [shared ? "-al" : "-a", from, to]);
};

const copy = process.platform === "darwin" ? cloneTree() : linkOrCopy;

export const folderOf = (root: string, project: Project, agent: number) =>
  join(copiesOf(root), `${project.name}-${agent}`);

export function copyOf(root: string, project: Project, agent: number): string {
  const source = installed(root, project);
  const folder = folderOf(root, project, agent);
  git(source, "worktree", "add", "--force", "--detach", "-q", folder);
  const notHeld = git(source, "ls-files", "-z", "--others", "--directory")
    .split("\0")
    .filter(Boolean);
  for (const entry of notHeld) {
    const path = entry.replace(/\/$/, "");
    mkdirSync(join(folder, dirname(path)), { recursive: true });
    copy(join(source, path), join(folder, path), basename(path) === "node_modules");
  }
  return folder;
}

export function removeCopies(root: string, projects: readonly Project[]): void {
  rmSync(copiesOf(root), { recursive: true, force: true });
  for (const project of projects) git(installed(root, project), "worktree", "prune");
}
