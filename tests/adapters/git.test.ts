import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { contentOf, REPOSITORY_VARIABLES, readFolder } from "../../src/adapters/git.ts";
import { SECOND } from "../../src/domain/units.ts";
import { isNewer } from "../../src/domain/version.ts";
import { createRepository, runGit } from "../repository.ts";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "menisk-"));
  createRepository(root, { "a.txt": "one", "apps/large/b.txt": "two" });
});
afterEach(() => rmSync(root, { recursive: true }));

const key = async (task = "check") => (await contentOf(task, root))?.key;
const gitIn = (folder: string, ...args: string[]) =>
  runGit(folder, "-c", "protocol.file.allow=always", ...args);

/** Another worktree of the repository, at the same commit. */
function otherWorktree(): string {
  const other = join(root, "..", `${basename(root)}-other`);
  gitIn(root, "worktree", "add", "-q", "--detach", other);
  return other;
}

describe("contentOf", () => {
  // What git ignores may differ from one to the next: a pass of one would be a false one in the other.
  test("the same files in another worktree are another content", async () => {
    const other = otherWorktree();
    const here = await contentOf("check", root);
    const there = await contentOf("check", other);
    rmSync(other, { recursive: true });
    expect(there?.name).toBe(here?.name);
    expect(there?.key).not.toBe(here?.key);
  });

  test("the same files give the same content", async () => {
    const clean = await key();
    expect(clean).toBeString();
    writeFileSync(join(root, "a.txt"), "changed");
    const changed = await key();
    expect(changed).not.toBe(clean);
    writeFileSync(join(root, "a.txt"), "changed again");
    expect(await key()).not.toBe(changed);
    writeFileSync(join(root, "a.txt"), "one");
    expect(await key()).toBe(clean);
  });

  test("the task is part of it", async () => {
    expect(await key("other")).not.toBe(await key());
  });

  test("a deleted file and a file made executable count", async () => {
    const seen = new Set([await key()]);
    chmodSync(join(root, "a.txt"), 0o755);
    seen.add(await key());
    rmSync(join(root, "a.txt"));
    seen.add(await key());
    expect(seen.size).toBe(3);
  });

  test("an untracked file counts, by its name, its text or its target", async () => {
    const seen = new Set([await key()]);
    writeFileSync(join(root, "new \u00e9.txt"), "1");
    seen.add(await key());
    writeFileSync(join(root, "new \u00e9.txt"), "2");
    seen.add(await key());
    symlinkSync("apps", join(root, "link"));
    seen.add(await key());
    expect(seen.size).toBe(4);
  });

  test("a file left in conflict by a merge counts by its text", async () => {
    gitIn(root, "checkout", "-q", "-b", "side");
    writeFileSync(join(root, "a.txt"), "side");
    gitIn(root, "commit", "-qam", "side");
    gitIn(root, "checkout", "-q", "-");
    writeFileSync(join(root, "a.txt"), "main");
    gitIn(root, "commit", "-qam", "main");
    gitIn(root, "merge", "side");
    const conflict = await key();
    expect(conflict).toBeString();
    writeFileSync(join(root, "a.txt"), "solved");
    expect(await key()).not.toBe(conflict);
  });

  test("no commit yet, or too many changed files: unknown", async () => {
    for (let n = 0; n <= 200; n++) writeFileSync(join(root, `${n}.txt`), "");
    expect(await key()).toBeUndefined();
    const empty = join(root, "empty");
    mkdirSync(empty);
    gitIn(empty, "init", "-q");
    expect(await contentOf("check", empty)).toBeUndefined();
  });

  test("a file that cannot be read: unknown", async () => {
    writeFileSync(join(root, "secret.txt"), "", { mode: 0 });
    expect(await key()).toBeUndefined();
  });

  test("an untracked repository inside this one hides its files", async () => {
    mkdirSync(join(root, "apps", "nested"));
    gitIn(join(root, "apps", "nested"), "init", "-q");
    expect(await key()).toBeUndefined();
  });

  test("a submodule counts by its commit, and hides its files when it differs from it", async () => {
    const library = join(root, "..", `${basename(root)}-library`);
    createRepository(library, { "lib.txt": "one" });
    const before = await key();
    gitIn(root, "submodule", "--quiet", "add", library, "library");
    const staged = await key();
    expect(staged).toBeString();
    expect(staged).not.toBe(before);
    gitIn(root, "commit", "-qm", "library");
    expect(await key()).toBeString();

    writeFileSync(join(root, "library", "lib.txt"), "two");
    expect(await key()).toBeUndefined();
    gitIn(join(root, "library"), "commit", "-qam", "two");
    expect(await key()).toBeUndefined();
    gitIn(join(root, "library"), "checkout", "-q", "HEAD~1");
    expect(await key()).toBeString();
    writeFileSync(join(root, "library", "new.txt"), "");
    expect(await key()).toBeUndefined();
    rmSync(library, { recursive: true });
  });
});

/** The first git that knows `safe.bareRepository`: an older one reads a planted folder, whatever it is told. */
const FIRST_GIT_WITH_SAFE_BARE = "2.38.0";
const installedGit = /\d+\.\d+\.\d+/.exec(
  Bun.spawnSync(["git", "--version"]).stdout.toString(),
)?.[0];
const isTooOld = isNewer(FIRST_GIT_WITH_SAFE_BARE, installedGit ?? "");

// `HEAD`, `config`, `objects` and `refs` can be committed, and git takes their folder for a bare repository.
test.skipIf(isTooOld)(
  `a folder that only looks like a repository runs nothing of its config (git ${FIRST_GIT_WITH_SAFE_BARE} or newer)`,
  async () => {
    const planted = join(root, "planted");
    const ran = join(root, "ran");
    mkdirSync(join(planted, "objects"), { recursive: true });
    mkdirSync(join(planted, "refs"));
    writeFileSync(join(planted, "HEAD"), "ref: refs/heads/main\n");
    writeFileSync(join(planted, "program"), `#!/bin/sh\ntouch '${ran}'\n`, { mode: 0o755 });
    writeFileSync(
      join(planted, "config"),
      `[core]\n\trepositoryformatversion = 0\n\tbare = false\n\tworktree = .\n\tfsmonitor = ${planted}/program\n`,
    );
    const { top } = await readFolder(planted);
    if (top !== undefined) await contentOf("check", top).catch(() => undefined);
    expect(existsSync(ran)).toBe(false);
    expect(top).toBeUndefined();
  },
);

test("a worktree of a bare repository is read, inside that repository or beside it", async () => {
  const bare = join(root, "bare.git");
  gitIn(root, "clone", "-q", "--bare", root, bare);
  const trees = [join(bare, "inside"), join(root, "beside")];
  for (const tree of trees) gitIn(bare, "worktree", "add", "-q", "--detach", tree);
  for (const tree of trees) {
    const { top, repository } = await readFolder(tree);
    expect([top, repository]).toEqual([realpathSync(tree), realpathSync(bare)]);
    expect(await contentOf("check", realpathSync(tree))).toBeDefined();
  }
  expect((await readFolder(bare)).top).toBeUndefined();
});

// The list is git's own fact: a git that adds one fails here. Clearing one an older git does not know is harmless.
test("every variable git lists as pointing it at a repository is cleared for every question", () => {
  const answer = Bun.spawnSync(["git", "rev-parse", "--local-env-vars"], { cwd: tmpdir() });
  const listed = answer.stdout.toString().split("\n").filter(Boolean);
  expect(answer.exitCode).toBe(0);
  expect(listed.length).toBeGreaterThan(0);
  const cleared: readonly string[] = REPOSITORY_VARIABLES;
  expect(listed.filter((name) => !cleared.includes(name))).toEqual([]);
});

// A watcher that hangs would hold the place of a job, and one that misses a change would answer for it.
test("the watcher that a repository names is not asked: git reads the files itself", async () => {
  const ran = join(root, "..", `${basename(root)}-ran`);
  const watcher = join(root, ".git", "watcher");
  writeFileSync(watcher, `#!/bin/sh\ntouch '${ran}'\n`, { mode: 0o755 });
  gitIn(root, "config", "core.fsmonitor", watcher);
  gitIn(root, "status");
  expect(existsSync(ran)).toBe(true);
  rmSync(ran);
  expect(await key()).toBeString();
  expect(existsSync(ran)).toBe(false);
});

/** Until the test ends and removes this program, so that a test that waits for it fails by its own limit. */
const HANGS = `while [ -e "$0" ]; do /bin/sleep 1; done`;

// A git that ends by itself has the real limit: a loaded machine can start it late.
test.each([
  ["that answers nothing", "exit 0", undefined],
  ["that someone stops", "kill -9 $$", undefined],
  ["that someone stops after a part of its answer", "echo part; kill -9 $$", undefined],
  ["that never answers", HANGS, SECOND],
  ["that never answers, with a child that keeps its pipe", `(${HANGS}); exit 0`, SECOND],
  [
    "that ends with a part of its answer, its child keeping the pipe",
    `echo part; (${HANGS}) &`,
    SECOND,
  ],
])(
  "a git %s leaves the files untold and the folder outside of a repository",
  async (_, does, limit) => {
    const git = join(root, "git");
    writeFileSync(git, `#!/bin/sh\n[ $# = 0 ] && exit\n${does}\n`, { mode: 0o755 });
    // Started once for nothing: macOS can take seconds to look at a new program, and the limit would end it before it does.
    Bun.spawnSync([git]);
    const source = join(import.meta.dir, "..", "..", "src", "adapters", "git.ts");
    const script = `
    const { contentOf, readFolder } = await import(${JSON.stringify(source)});
    const [content, { top, folder }] = await Promise.all([contentOf("check", ".", ${limit}), readFolder(".", ${limit})]);
    console.log(content, top, folder);`;
    const child = Bun.spawn([process.execPath, "-e", script], { cwd: root, env: { PATH: root } });
    expect(await new Response(child.stdout).text()).toBe("undefined undefined .\n");
  },
);

describe("readFolder", () => {
  test("the worktrees of a repository share its name, not their top", async () => {
    const other = otherWorktree();
    const here = await readFolder(join(root, "apps", "large"));
    const there = await readFolder(join(other, "apps", "large"));
    expect(here.folder).toBe("apps/large/");
    expect([there.repository, there.folder]).toEqual([here.repository, here.folder]);
    expect(there.top).not.toBe(here.top);
    rmSync(other, { recursive: true });
  });

  // A child, since the environment of this process is read once, when it starts.
  test.each([
    ["GIT_DIR", ".git"],
    ["GIT_WORK_TREE", "apps"],
    ["GIT_COMMON_DIR", "apps"],
  ])("%s in the environment does not decide the folder", async (name, inside) => {
    const source = join(import.meta.dir, "..", "..", "src", "adapters", "git.ts");
    const script = `
      const { readFolder } = await import(${JSON.stringify(source)});
      console.log((await readFolder(${JSON.stringify(join(root, "apps", "large"))})).folder);`;
    const child = Bun.spawn([process.execPath, "-e", script], {
      env: { ...process.env, [name]: join(root, inside) },
      stdout: "pipe",
    });
    expect(await new Response(child.stdout).text()).toBe("apps/large/\n");
  });

  test("pin: the top of a repository is the empty folder, as the `folder` of a rule reads it", async () => {
    expect((await readFolder(root)).folder).toBe("");
  });

  test("outside of a repository, the folder is all there is", async () => {
    expect(await readFolder(tmpdir())).toMatchObject({
      top: undefined,
      repository: undefined,
      folder: tmpdir(),
    });
  });

  test("what the repository holds is read from its top folder", async () => {
    const { place } = await readFolder(join(root, "apps"));
    expect(place.repositoryHas("apps/large")).toBe(true);
    expect(place.repositoryHas("apps/small")).toBe(false);
    expect((await readFolder(tmpdir())).place.repositoryHas("apps/large")).toBe(false);
  });

  test("a folder is read from where the command runs", async () => {
    const { place } = await readFolder(join(root, "apps"));
    mkdirSync(join(root, "top"));
    expect(["large", ".", "top", "large/b.txt", "x".repeat(5000)].map(place.isFolder)).toEqual([
      true,
      true,
      false,
      false,
      false,
    ]);
  });
});
