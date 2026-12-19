import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { programHome } from "./program-home.ts";
import { ReleaseError } from "./release.ts";
import { dialect, onWindows } from "./system.ts";

/**
 * The one installer of this system, which is also what a stranger runs the first time. Menisk downloads,
 * checks and places nothing itself: it hands the script of the latest release to the shell and lets
 * its output through. Windows has its own script, chosen by the platform, and nowhere else.
 */
export interface Installer {
  /** The file of a release that holds it. */
  asset: string;
  /** Where it puts the program. */
  placed(): string;
  /** Whether a text is the script that Menisk runs: a page that is not it is never run. */
  isScript(script: string): boolean;
  /** Runs the script as the install line does, in this environment; its exit code. */
  run(script: string): Promise<number>;
}

const linesOf = (script: string) => script.trimEnd().split("\n");

export const SHELL_SCRIPT: Installer = {
  asset: "install.sh",
  placed: () => join(homedir(), ".local", "bin", dialect.program),
  // What install.sh is: its first line and its last.
  isScript: (script) => {
    const lines = linesOf(script);
    return lines[0] === "#!/bin/sh" && lines.at(-1) === 'main "$@"';
  },
  run: (script) =>
    Bun.spawn(["/bin/sh"], {
      env: process.env,
      stdin: new Blob([script]),
      stdout: "inherit",
      stderr: "inherit",
    }).exited,
};

/** What install.ps1 is: its first line, the block that ends it, and the line that starts the block. */
export const POWERSHELL_SCRIPT: Installer = {
  asset: "install.ps1",
  placed: () => join(programHome(process.env, homedir()), ".local", "bin", dialect.program),
  isScript: (script) => {
    const lines = linesOf(script);
    return (
      (lines[0] ?? "").startsWith("# Installs Menisk for this machine") &&
      lines.at(-1) === "}" &&
      lines.at(-2)?.trim() === "Install-Menisk"
    );
  },
  // A file, not the input of a shell: its exit code is the one of its `throw`, and it runs as `iex` does it.
  run: async (script) => {
    const folder = mkdtempSync(join(tmpdir(), "menisk-update-"));
    try {
      const file = join(folder, "install.ps1");
      writeFileSync(file, script);
      // Windows PowerShell computes its own module path: the one of a PowerShell 7 that started Menisk hides
      // its cmdlets (Get-FileHash) from it.
      const { PSModulePath: _modules, ...env } = process.env;
      return await Bun.spawn(
        ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", file],
        { env, stdin: "ignore", stdout: "inherit", stderr: "inherit" },
      ).exited;
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  },
};

export const checked = (installer: Installer): Installer => ({
  ...installer,
  run: (script) => {
    if (!installer.isScript(script))
      throw new ReleaseError(
        "the installer of the release is not the script Menisk runs: nothing was run",
      );
    return installer.run(script);
  },
});

export const INSTALLER: Installer = checked(onWindows ? POWERSHELL_SCRIPT : SHELL_SCRIPT);

/** Whether the running program is the one the installer places and replaces: a copy elsewhere is not its to touch. */
export function isPlacedProgram(installer: Installer, running: string): boolean {
  const real = (path: string) => {
    try {
      return realpathSync(path);
    } catch {
      return path;
    }
  };
  return real(running) === real(installer.placed());
}
