import { existsSync } from "node:fs";
import { onWindows } from "./system.ts";

/**
 * The home the hook line reads: `$HOME` of the shell that runs it. On Windows that shell is Git Bash, which
 * takes HOME from the environment when it is set (git often sets it to a folder of its own), else
 * %HOMEDRIVE%%HOMEPATH% when that folder exists (a network home), else the profile. The program goes there,
 * and install.ps1 follows the same order: tests/install-ps1.test.ts holds the two together. Elsewhere HOME
 * is the home, which the caller passes.
 */
export function programHome(env: NodeJS.ProcessEnv, home: string, windows = onWindows): string {
  if (!windows) return home;
  if (env.HOME) return env.HOME;
  const network = env.HOMEDRIVE && env.HOMEPATH ? `${env.HOMEDRIVE}${env.HOMEPATH}` : "";
  return network && existsSync(network) ? network : home;
}
