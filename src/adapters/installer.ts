/**
 * The one installer of this system, which is also what a stranger runs the first time. Menisk downloads,
 * checks and places nothing itself: it hands the script of the latest release to the shell and lets
 * its output through. Another system (Windows, with its own script) adds its entry here, chosen by
 * the platform, and nowhere else.
 */
export interface Installer {
  /** The file of a release that holds it. */
  asset: string;
  /** Runs the script as `curl ... | sh` does, in this environment; its exit code. */
  run(script: string): Promise<number>;
}

export const INSTALLER: Installer = {
  asset: "install.sh",
  run: (script) =>
    Bun.spawn(["sh"], {
      env: process.env,
      stdin: new Blob([script]),
      stdout: "inherit",
      stderr: "inherit",
    }).exited,
};
