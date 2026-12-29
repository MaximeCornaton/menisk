import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { PassedThrough } from "../domain/exits.ts";
import { PROGRAM_IN_HOME } from "../domain/places.ts";
import { ReleaseError } from "./release.ts";
import { runnable } from "./start-program.ts";

/**
 * The one installer of this system, which is also what a stranger runs the first time. Menisk downloads,
 * checks and places nothing itself: it hands the script of the latest release to the shell and lets
 * its output through. Another system (Windows, with its own script) adds its entry here, chosen by
 * the platform, and nowhere else.
 */
export interface Installer {
  /** The file of a release that holds it. */
  asset: string;
  /** Where it puts the program. */
  placed(): string;
  /** Runs the script as the install line does, in this environment; its status. */
  run(script: string): Promise<PassedThrough>;
}

/** What install.sh is: its first line and its last, so that a page that is not it is never run. */
const FIRST_LINE = "#!/bin/sh";
const LAST_LINE = 'main "$@"';

export const INSTALLER: Installer = {
  asset: "install.sh",
  placed: () => join(homedir(), PROGRAM_IN_HOME),
  run: (script) => {
    const lines = script.trimEnd().split("\n");
    if (lines[0] !== FIRST_LINE || lines.at(-1) !== LAST_LINE)
      throw new ReleaseError(
        "the installer of the release is not the script Menisk runs: nothing was run",
      );
    return Bun.spawn(["/bin/sh"], {
      env: process.env,
      stdin: new Blob([script]),
      stdout: "inherit",
      stderr: "inherit",
    }).exited.then(PassedThrough.exited);
  },
};

/** Where the installer puts the program, when nothing there can be run. */
export const unrunnableProgram = (installer: Installer): string | undefined =>
  runnable(installer.placed()) ? undefined : installer.placed();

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
