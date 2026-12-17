import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// No PowerShell runs here: these hold the safety rules of install.sh in the text of install.ps1, until a Windows
// machine runs it (the release workflow does, on windows-latest).
const script = readFileSync(join(import.meta.dir, "..", "install.ps1"), "utf8");
const code = script
  .split("\n")
  .filter((line) => !line.trimStart().startsWith("#"))
  .join("\n");
const at = (text: string) => {
  const found = code.indexOf(text);
  expect(found).toBeGreaterThanOrEqual(0);
  return found;
};

describe("install.ps1", () => {
  test("is started by its last line, so a download cut short runs nothing", () => {
    const lines = script.trimEnd().split("\n");
    expect(lines.at(-1)).toBe("Install-Menisk");
    expect(lines.filter((line) => /^[A-Za-z]/.test(line) && !/^(function|\})/.test(line))).toEqual([
      "Install-Menisk",
    ]);
  });

  test("checks the checksum, then runs the program, then puts it in place", () => {
    expect(at("Get-Sha256 $program")).toBeLessThan(at("Invoke-Native $program"));
    expect(at("Invoke-Native $program")).toBeLessThan(at("Move-Item"));
    expect(at("Move-Item")).toBeLessThan(at("& $target install"));
  });

  test("never closes the terminal of the person who ran it through iex", () => {
    expect(code).not.toMatch(/\bexit\b/);
  });

  test("runs nothing it downloaded before its checksum", () => {
    expect(code).not.toMatch(/Invoke-Expression|\biex\b/);
  });

  test("downloads over https only, redirects included, unless a test gives a folder", () => {
    expect(code).toContain("Scheme -ne 'https'");
    expect(code).toContain("-not $env:MENISK_BASE_URL -and -not $Base.StartsWith('https://')");
  });

  test("puts the program beside its place and replaces no folder", () => {
    expect(code).toContain('Join-Path $dir ".menisk.');
    expect(code).toContain("-PathType Container");
  });
});
