import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** A git repository for a test, with these files committed. */
export function createRepository(root: string, files: Record<string, string>): void {
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), content);
  }
  runGit(root, "init", "-q");
  runGit(root, "add", ".");
  runGit(root, "commit", "-q", "-m", "files");
}

/** Whatever the person of this machine has in their own git settings. */
export function runGit(folder: string, ...args: string[]): void {
  Bun.spawnSync(["git", "-C", folder, ...args], {
    env: {
      ...process.env,
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_AUTHOR_NAME: "test",
      GIT_AUTHOR_EMAIL: "test@localhost",
      GIT_COMMITTER_NAME: "test",
      GIT_COMMITTER_EMAIL: "test@localhost",
    },
    stdout: "ignore",
    stderr: "ignore",
  });
}
