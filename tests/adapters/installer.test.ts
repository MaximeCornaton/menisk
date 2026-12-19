import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import {
  checked,
  INSTALLER,
  isPlacedProgram,
  POWERSHELL_SCRIPT,
  SHELL_SCRIPT,
} from "../../src/adapters/installer.ts";
import { ReleaseError } from "../../src/adapters/release.ts";
import { onWindows } from "../../src/adapters/system.ts";
import { deleteProgram, LEFTOVER } from "../../src/cli/program-words.ts";
import { posixDialect, windowsDialect } from "../../src/domain/dialect.ts";

const root = join(import.meta.dir, "..", "..");
const shell = await Bun.file(join(root, "install.sh")).text();
const powershell = await Bun.file(join(root, "install.ps1")).text();

describe("the script an installer accepts", () => {
  test("its own script, and only that one", () => {
    expect(SHELL_SCRIPT.isScript(shell)).toBe(true);
    expect(POWERSHELL_SCRIPT.isScript(powershell)).toBe(true);
    expect(SHELL_SCRIPT.isScript(powershell)).toBe(false);
    expect(POWERSHELL_SCRIPT.isScript(shell)).toBe(false);
  });

  test.each([
    ["a page", "<html><body>Not found</body></html>"],
    ["nothing", ""],
    ["a script cut short", "#!/bin/sh\nmain() { :; }\n"],
  ])("never %s", (_, page) => {
    expect(SHELL_SCRIPT.isScript(page)).toBe(false);
    expect(POWERSHELL_SCRIPT.isScript(page)).toBe(false);
  });

  test("a powershell script cut before its start line is not run", () => {
    const cut = powershell.split("\n").slice(0, -4).join("\n");
    expect(POWERSHELL_SCRIPT.isScript(cut)).toBe(false);
  });

  test("a page that is not the script is refused before anything runs", () => {
    expect(() => checked(POWERSHELL_SCRIPT).run("echo hi")).toThrow(ReleaseError);
    expect(() => checked(SHELL_SCRIPT).run("echo hi")).toThrow(ReleaseError);
  });
});

describe("the program an installer placed", () => {
  test("is the one that runs from its place, and no copy elsewhere", () => {
    const folder = mkdtempSync(join(tmpdir(), "menisk-placed-"));
    try {
      const copy = join(folder, "menisk-copy");
      writeFileSync(copy, "x");
      expect(isPlacedProgram(INSTALLER, copy)).toBe(false);
      expect(isPlacedProgram(INSTALLER, INSTALLER.placed())).toBe(true);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  // On Windows the hook reads the $HOME of Git Bash, and the program goes there: not always the profile.
  test.skipIf(!onWindows)("goes where HOME says, which may not be the profile", () => {
    const folder = mkdtempSync(join(tmpdir(), "menisk-home-"));
    const given = process.env.HOME;
    try {
      process.env.HOME = folder;
      expect(INSTALLER.placed()).toBe(join(folder, ".local", "bin", windowsDialect.program));
      mkdirSync(join(folder, ".local", "bin"), { recursive: true });
      writeFileSync(INSTALLER.placed(), "x");
      expect(isPlacedProgram(INSTALLER, INSTALLER.placed())).toBe(true);
      expect(INSTALLER.placed().startsWith(homedir())).toBe(false);
    } finally {
      if (given === undefined) delete process.env.HOME;
      else process.env.HOME = given;
      rmSync(folder, { recursive: true, force: true });
    }
  });
});

describe("what uninstall tells to delete", () => {
  const bin = join(homedir(), ".local", "bin");

  test.each([
    ["posix", posixDialect, "menisk"],
    ["windows", windowsDialect, "menisk.exe"],
  ])("on %s: the program, then the copies an update left", (_, dialect, name) => {
    const left = ".menisk-old-0a1b2c3d.exe";
    const said = deleteProgram(bin, homedir(), dialect, [left]);
    expect(said).toContain(name);
    expect(said).toContain(left);
    expect(deleteProgram(bin, homedir(), dialect)).not.toContain(left);
  });

  test("only what install.ps1 names is a leftover", () => {
    expect(LEFTOVER.test(".menisk-old-0a1b2c3d.exe")).toBe(true);
    for (const other of [
      "menisk.exe",
      ".menisk.0a1b2c3d",
      ".menisk-old-.exe",
      "x.menisk-old-1.exe",
    ])
      expect(LEFTOVER.test(other)).toBe(false);
  });
});
