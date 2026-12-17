import { afterEach, beforeEach, expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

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
