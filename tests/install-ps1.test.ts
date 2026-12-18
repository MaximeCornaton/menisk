import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// install.ps1 is run as a person runs it, as text given to iex, by the PowerShell of this machine: Windows only.
const shell = process.platform === "win32" ? (Bun.which("pwsh") ?? Bun.which("powershell")) : null;
const SCRIPT = join(import.meta.dir, "..", "install.ps1");

let root: string;
let profile: string;
let githome: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "menisk-ps1-"));
  profile = join(root, "profile");
  githome = join(root, "githome");
  mkdirSync(profile);
  mkdirSync(githome);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

/** What the caller's session holds before and after `iex`: what changed, as one line of JSON. */
const IEX = `
$before = @{}; Get-Variable | ForEach-Object { $before[$_.Name] = "$($_.Value)" }
$functions = @(Get-ChildItem function:).Name
$mine = 'mine', 'before', 'functions', 'failed', 'changed', 'added', 'Error', '_', 'PSItem', 'StackTrace', 'matches', 'LASTEXITCODE'
$failed = $false
try { Get-Content -Raw -LiteralPath $env:SCRIPT | Invoke-Expression } catch { $failed = $true }
$changed = @(Get-Variable | Where-Object { $_.Name -notin $mine -and $before[$_.Name] -ne "$($_.Value)" } | ForEach-Object { $_.Name })
$added = @(Get-ChildItem function: | ForEach-Object { $_.Name } | Where-Object { $_ -notin $functions })
@{ failed = $failed; changed = @($changed); added = @($added) } | ConvertTo-Json -Compress
`;

async function iex(env: Record<string, string>) {
  const child = Bun.spawn([shell ?? "", "-NoProfile", "-Command", IEX], {
    env: { ...process.env, SCRIPT, USERPROFILE: profile, HOME: githome, ...env },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [output, errors] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { output: output.trim().split("\n").at(-1) ?? "", errors };
}

/** A folder that looks like a release, whose checksum is not the program's: the install gets as far as it can. */
function release() {
  const served = join(root, "served");
  mkdirSync(served);
  writeFileSync(join(served, "menisk-windows-x64.exe"), "not a program");
  writeFileSync(join(served, "SHA256SUMS"), `${"0".repeat(64)}  menisk-windows-x64.exe\n`);
  return pathToFileURL(served).href;
}

describe.skipIf(!shell)("install.ps1, given to iex", () => {
  test("leaves nothing in the session of the person: no variable changed, no function added", async () => {
    const { output } = await iex({ MENISK_BASE_URL: release() });
    expect(JSON.parse(output)).toEqual({ failed: true, changed: [], added: [] });
  });

  test("puts the program where $HOME says, which is not the profile when git has set HOME", async () => {
    await iex({ MENISK_BASE_URL: release() });
    expect(existsSync(join(githome, ".local", "bin"))).toBe(true);
    expect(existsSync(join(profile, ".local"))).toBe(false);
  });

  // Nothing is asked of an address that is not https: not even a request is sent.
  test.each(["http", "ftp", "gopher"])(
    "asks nothing of a %s address, and writes nothing",
    async (scheme) => {
      let asked = 0;
      const server = Bun.serve({
        port: 0,
        hostname: "127.0.0.1",
        fetch: () => {
          asked++;
          return new Response("no", { status: 404 });
        },
      });
      try {
        const { output } = await iex({ MENISK_BASE_URL: `${scheme}://127.0.0.1:${server.port}` });
        expect(JSON.parse(output).failed).toBe(true);
        expect(asked).toBe(0);
        expect(existsSync(join(githome, ".local"))).toBe(false);
      } finally {
        await server.stop(true);
      }
    },
  );
});
