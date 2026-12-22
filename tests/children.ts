import { onWindows } from "./platform.ts";

/** Child processes for the tests, made of bun itself: the same on every system, with no shell and no sleep. */

/** What a child runs to stay alive. */
export const WAIT = "await Bun.sleep(60_000);";

/** A program that runs `script` with bun. */
export const bun = (script: string): string[] => [process.execPath, "--no-env-file", "-e", script];

/** The script of a process that starts `children`, each the script of its own, and then waits. */
export const parentOf = (...children: string[]): string =>
  `${children
    .map((child) => `Bun.spawn(${JSON.stringify(bun(child))}, { stdout: "ignore" });`)
    .join("\n")}\n${WAIT}`;

/** Where a shell script is run by the tests: Git Bash on Windows, which is the shell of the hook there. */
export const SH = onWindows ? "sh" : "/bin/sh";

/** A path as a shell reads it between double quotes: with `/`, which every shell takes, Windows included. */
export const forShell = (path: string): string => path.replaceAll("\\", "/");
