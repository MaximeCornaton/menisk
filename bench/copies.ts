// The copy of an installed project that one agent works in: a worktree, so that Menisk shares its history as between
// the worktrees of a person. The one home of where projects and copies are.
import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { Project } from "./projects.ts";

export const installed = (root: string, project: Project) => join(root, "projects", project.name);

const copiesOf = (root: string) => join(root, "copies");

const git = (folder: string, ...args: string[]) =>
  execFileSync("git", ["-C", folder, ...args], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });

/** Installed packages are shared by hard links (a clone on macOS): no command writes into one. */
const LINKED = process.platform === "darwin" ? ["-cR"] : ["-al"];
/** What the install built is copied: a build writes into it, and two builds must not write into one file. */
const COPIED = process.platform === "darwin" ? ["-cR"] : ["-a"];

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
    const how = basename(path) === "node_modules" ? LINKED : COPIED;
    execFileSync("mkdir", ["-p", join(folder, dirname(path))]);
    execFileSync("cp", [...how, join(source, path), join(folder, path)]);
  }
  return folder;
}

export function removeCopies(root: string, projects: readonly Project[]): void {
  rmSync(copiesOf(root), { recursive: true, force: true });
  for (const project of projects) git(installed(root, project), "worktree", "prune");
}
