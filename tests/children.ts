import { onWindows } from "./platform.ts";

/** Child processes for the tests, made of bun itself: the same on every system, with no shell and no sleep. */

/** What a child runs to stay alive. */
export const WAIT = "await Bun.sleep(60_000);";

/** A program that runs `script` with bun. */
export const bun = (script: string): string[] => [process.execPath, "--no-env-file", "-e", script];

/** Where a shell script is run by the tests: Git Bash on Windows, which is the shell of the hook there. */
export const SH = onWindows ? "sh" : "/bin/sh";

/** A path as a shell reads it between double quotes: with `/`, which every shell takes, Windows included. */
export const forShell = (path: string): string => path.replaceAll("\\", "/");

/** The variables that say where the home of a child is: Windows reads `USERPROFILE`, the other systems `HOME`. */
export const homeEnv = (home: string) => ({ HOME: home, USERPROFILE: home });
