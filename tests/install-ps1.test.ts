import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { programHome } from "../src/adapters/program-home.ts";
import { windowsDialect } from "../src/domain/dialect.ts";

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

/** The environment of the person: `undefined` takes a variable away. */
function environment(given: Record<string, string | undefined>) {
  const all: Record<string, string | undefined> = {
    ...process.env,
    SCRIPT,
    USERPROFILE: profile,
    HOME: githome,
    ...given,
  };
  return Object.fromEntries(
    Object.entries(all).filter(([, value]) => value !== undefined),
  ) as Record<string, string>;
}

async function iex(env: Record<string, string | undefined>) {
  const child = Bun.spawn([shell ?? "", "-NoProfile", "-Command", IEX], {
    env: environment(env),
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

/** A program that does what install.ps1 asks of one, as a real executable: its version, and `install`. */
async function program(folder: string): Promise<string> {
  mkdirSync(folder, { recursive: true });
  const source = join(folder, "stub.ts");
  writeFileSync(
    source,
    'console.log(process.argv[2] === "--version" ? "menisk 0.0.0-test" : "installed");',
  );
  const exe = join(folder, "menisk-windows-x64.exe");
  const built = Bun.spawn([process.execPath, "build", "--compile", source, "--outfile", exe], {
    stdout: "ignore",
    stderr: "inherit",
  });
  if ((await built.exited) !== 0) throw new Error("the stub program was not built");
  const hash = new Bun.CryptoHasher("sha256").update(readFileSync(exe)).digest("hex");
  writeFileSync(join(folder, "SHA256SUMS"), `${hash}  menisk-windows-x64.exe\n`);
  return pathToFileURL(folder).href;
}

describe.skipIf(!shell)("install.ps1, given to iex", () => {
  test("leaves nothing in the session of the person: no variable changed, no function added", async () => {
    const { output } = await iex({ MENISK_BASE_URL: release() });
    expect(JSON.parse(output)).toEqual({ failed: true, changed: [], added: [] });
  });

  test("leaves nothing in the session of the person either when the install succeeds", async () => {
    const { output, errors } = await iex({ MENISK_BASE_URL: await program(join(root, "stub")) });
    expect(errors).toBe("");
    expect(JSON.parse(output)).toEqual({ failed: false, changed: [], added: [] });
    expect(existsSync(join(githome, ".local", "bin", "menisk.exe"))).toBe(true);
  });

  // The folder is the one the program asks of itself (src/adapters/program-home.ts): the hook line is only as
  // good as that agreement. The three ways Git Bash finds its $HOME.
  test.each([
    ["HOME is set", {}],
    ["HOME is not set and HOMEDRIVE and HOMEPATH name a folder", "network"],
    ["HOME is not set and the folder of HOMEDRIVE and HOMEPATH does not exist", "nowhere"],
  ] as const)("the program goes where programHome says when %s", async (_, given) => {
    const network = join(root, "network");
    mkdirSync(network);
    const env =
      given === "network" || given === "nowhere"
        ? {
            HOME: undefined,
            HOMEDRIVE: network.slice(0, 2),
            HOMEPATH: given === "network" ? network.slice(2) : join(root, "nowhere").slice(2),
          }
        : given;
    await iex({ MENISK_BASE_URL: release(), ...env });
    const home = programHome(environment(env), profile, windowsDialect);
    expect(existsSync(join(home, ".local", "bin"))).toBe(true);
    for (const other of [profile, githome, network].filter((folder) => folder !== home))
      expect(existsSync(join(other, ".local"))).toBe(false);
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

  describe("when it fails, or was interrupted", () => {
    const bin = () => join(githome, ".local", "bin");
    const placedProgram = () => join(bin(), "menisk.exe");

    /** Runs the script as a person does, and tells what it said when it stopped. */
    async function says(env: Record<string, string | undefined>) {
      const child = Bun.spawn(
        [
          shell ?? "",
          "-NoProfile",
          "-Command",
          "try { Get-Content -Raw -LiteralPath $env:SCRIPT | Invoke-Expression; 'ok' } catch { $_.Exception.Message }",
        ],
        { env: environment(env), stdout: "pipe", stderr: "pipe" },
      );
      const [output] = await Promise.all([new Response(child.stdout).text(), child.exited]);
      return output.trim().split("\n").at(-1) ?? "";
    }

    /** A release whose file is `content`, listed as `listed` (the real hash when it is not given). */
    function published(content: string | Buffer, listed?: string) {
      const served = join(root, "served-by-test");
      mkdirSync(served, { recursive: true });
      writeFileSync(join(served, "menisk-windows-x64.exe"), content);
      const hash = listed ?? new Bun.CryptoHasher("sha256").update(content).digest("hex");
      writeFileSync(join(served, "SHA256SUMS"), `${hash}  menisk-windows-x64.exe\n`);
      return pathToFileURL(served).href;
    }

    test("a checksum that is not the published one installs nothing and keeps the old program", async () => {
      mkdirSync(bin(), { recursive: true });
      writeFileSync(placedProgram(), "old");
      const message = await says({ MENISK_BASE_URL: published("a program", "f".repeat(64)) });
      expect(message).toContain("checksum of menisk-windows-x64.exe is not the one published");
      expect(readFileSync(placedProgram(), "utf8")).toBe("old");
      expect(readdirSync(bin())).toEqual(["menisk.exe"]);
    });

    test("a program that SHA256SUMS does not list installs nothing", async () => {
      const url = published("a program");
      writeFileSync(join(root, "served-by-test", "SHA256SUMS"), "");
      expect(await says({ MENISK_BASE_URL: url })).toContain(
        "SHA256SUMS does not list menisk-windows-x64.exe",
      );
      expect(existsSync(placedProgram())).toBe(false);
    });

    test("a program that does not run here installs nothing", async () => {
      const message = await says({ MENISK_BASE_URL: published("this is not an executable") });
      expect(message).toContain("does not run on this system: nothing was installed");
      expect(existsSync(placedProgram())).toBe(false);
      expect(readdirSync(bin())).toEqual([]);
    });

    test("a folder where the program goes stops it before anything is replaced", async () => {
      mkdirSync(placedProgram(), { recursive: true });
      const message = await says({ MENISK_BASE_URL: published("x") });
      expect(message).toContain("is a folder");
      expect(readdirSync(bin())).toEqual(["menisk.exe"]);
    });

    test("an update moves the old program aside, places the new one and deletes the aside", async () => {
      mkdirSync(bin(), { recursive: true });
      writeFileSync(placedProgram(), "the old program");
      const message = await says({ MENISK_BASE_URL: await program(join(root, "stub")) });
      expect(message).toBe("ok");
      expect(readdirSync(bin())).toEqual(["menisk.exe"]);
      expect(readFileSync(placedProgram()).length).toBeGreaterThan("the old program".length);
    });

    test("an install that was cut puts the program back, and clears the work folders and asides", async () => {
      mkdirSync(bin(), { recursive: true });
      // The program was moved aside, and the new one never came: a program must be back whatever happens next.
      writeFileSync(join(bin(), ".menisk-old-00000001.exe"), "the program of the person");
      writeFileSync(join(bin(), ".menisk-old-00000002.exe"), "an older aside");
      mkdirSync(join(bin(), ".menisk.deadbeef"));
      writeFileSync(join(bin(), ".menisk.deadbeef", "menisk.exe"), "half a download");
      // The release fails, so what is left is what the start put right.
      await says({ MENISK_BASE_URL: published("a program", "f".repeat(64)) });
      expect(readdirSync(bin())).toEqual(["menisk.exe"]);
      expect(readFileSync(placedProgram(), "utf8")).not.toBe("half a download");
      expect(["the program of the person", "an older aside"]).toContain(
        readFileSync(placedProgram(), "utf8"),
      );
    });
  });
});
