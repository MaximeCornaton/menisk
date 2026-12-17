import { afterEach, beforeEach, expect, setDefaultTimeout, test } from "bun:test";
import {
  copyFileSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Under a loaded machine a shell script that lists 50 items takes seconds.
setDefaultTimeout(120_000);

/** A copy of the installer: the real one would read the config.env of this machine. */
let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "menisk-setup-"));
  for (const folder of ["engine", "profile", "home"]) mkdirSync(join(root, folder));
  copyFileSync(join(import.meta.dir, "..", "setup.sh"), join(root, "engine", "setup.sh"));
  writeFileSync(join(root, "engine", "manifest.tsv"), "copy\ta\t@HOME@/a\n");
});
afterEach(() => rmSync(root, { recursive: true }));

function doctor(env: Record<string, string> = {}): string {
  const asked = Bun.spawnSync([join(root, "engine", "setup.sh"), "doctor"], {
    env: { PATH: process.env.PATH, HOME: join(root, "home"), ...env },
  });
  return asked.stdout.toString();
}

test("the engine alone needs no secrets", () => {
  expect(doctor()).not.toContain("SECRETS");
});

test("a profile with settings does, wherever they are in its manifest", () => {
  const PROFILE = join(root, "profile");
  const others = Array.from({ length: 50 }, (_, n) => `copy\t${n}\t@HOME@/${n}`);
  const manifest = ["settings\tb.json\t@HOME@/b.json", ...others].join("\n");
  writeFileSync(join(PROFILE, "manifest.tsv"), `${manifest}\n`);
  expect(doctor({ PROFILE })).toContain("SECRETS MISSING");
});

/** A `cp -pRn` that does nothing and fails, as a full disk or a folder it may not write does. */
function applyLink(failingCopy: boolean) {
  const home = join(root, "home");
  mkdirSync(join(home, "memory", "sub"), { recursive: true });
  writeFileSync(join(home, "memory", "sub", "note.md"), "mine");
  writeFileSync(join(root, "engine", "manifest.tsv"), "link\tmemory\t@HOME@/memory\n");
  mkdirSync(join(root, "engine", "memory"));
  const shims = join(root, "shims");
  mkdirSync(shims);
  const cp = join(shims, "cp");
  writeFileSync(cp, '#!/bin/sh\ncase "$*" in *-pRn*) exit 1;; esac\nexec /bin/cp "$@"\n', {
    mode: 0o755,
  });
  const asked = Bun.spawnSync([join(root, "engine", "setup.sh"), "apply", "--yes"], {
    env: { PATH: `${failingCopy ? `${shims}:` : ""}${process.env.PATH}`, HOME: home },
  });
  return { code: asked.exitCode, error: asked.stderr.toString(), home };
}

test("a folder that was not copied is not replaced by the link", () => {
  const { code, error, home } = applyLink(true);
  expect(code).not.toBe(0);
  expect(error).toContain("./sub");
  expect(readFileSync(join(home, "memory", "sub", "note.md"), "utf8")).toBe("mine");
  expect(lstatSync(join(home, "memory")).isSymbolicLink()).toBe(false);
});

test("a folder that was copied becomes the link", () => {
  const { code, home } = applyLink(false);
  expect(code).toBe(0);
  expect(lstatSync(join(home, "memory")).isSymbolicLink()).toBe(true);
  expect(readFileSync(join(root, "engine", "memory", "sub", "note.md"), "utf8")).toBe("mine");
});

test("the engine installs nothing in the folder of Claude Code: what is there is the person's", () => {
  const manifest = readFileSync(join(import.meta.dir, "..", "manifest.tsv"), "utf8");
  const targets = manifest
    .split("\n")
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => line.split("\t")[2]);
  expect(targets).toEqual(["@HOME@/.local/bin/menisk"]);
});
