import { delimiter, join } from "node:path";
import { onWindows as WINDOWS } from "../adapters/system.ts";
import { below } from "../domain/folder.ts";
import { type Inline, v } from "./terminal/blocks.ts";

export const PROGRAM = WINDOWS ? "menisk.exe" : "menisk";

/** One word for the shell of the person, whatever the path holds (a space in the folder of an agent). */
export const quoted = (path: string): string =>
  WINDOWS ? `'${path.replaceAll("'", "''")}'` : `'${path.replaceAll("'", "'\\''")}'`;

/**
 * A path of the program as the person types it: through `~` when it is below the home of the profile (PowerShell
 * reads `~` there), whole when it is not, which is the case when git has set HOME to a folder of its own.
 */
function typed(path: string, home: string): string {
  const rest = below(path, home, WINDOWS);
  if (rest !== undefined) return `~${rest}`;
  return WINDOWS ? quoted(path) : path;
}

/** The program's folder as the Path of a Windows user says it: through %USERPROFILE% when it is below it. */
function inRegistry(folder: string, profile: string | undefined): string {
  const rest = profile === undefined ? undefined : below(folder, profile, true);
  return rest === undefined ? folder : `%USERPROFILE%${rest}`;
}

/**
 * The PowerShell that adds the folder to the Path of the user: read as it is stored (`%VAR%` left unexpanded),
 * written back as an expandable string, and only when the folder is not there yet. The write is then told to
 * the system (WM_SETTINGCHANGE, which `SetEnvironmentVariable` sends): a terminal started from Explorer reads the
 * Path of the registry when it starts, and only a window that was told reads it again.
 */
export function pathCommand(folder: string, profile: string | undefined): string {
  const word = (text: string) => `'${text.replaceAll("'", "''")}'`;
  return [
    "$k = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true)",
    "$p = $k.GetValue('Path', '', 'DoNotExpandEnvironmentNames')",
    `$d = ${word(inRegistry(folder, profile))}`,
    `$f = ${word(folder)}`,
    // Deleting a variable that is not there writes nothing, and tells every window that the environment changed.
    "if (($p -split ';') -notcontains $d -and ($p -split ';') -notcontains $f) { $k.SetValue('Path', $(if ($p) { \"$d;$p\" } else { $d }), 'ExpandString'); $k.Close(); [Environment]::SetEnvironmentVariable('MENISK_NOTIFY', $null, 'User') } else { $k.Close() }",
  ].join("; ");
}

/** What to do when the folder of the program is not in the PATH. */
export const pathAdvice = (folder: string): Inline =>
  WINDOWS
    ? [
        "Run this in PowerShell, then open a new terminal: ",
        v.name(pathCommand(folder, process.env.USERPROFILE)),
      ]
    : ["Add this to your shell profile: ", v.name('export PATH="$HOME/.local/bin:$PATH"')];

/** The folder of the program is one of those the PATH names. */
export function isInPath(path: string | undefined, folder: string): boolean {
  return (path ?? "")
    .split(delimiter)
    .filter(Boolean)
    .some((entry) => below(entry, folder, WINDOWS) === "");
}

/** The program, by the name that works whatever the PATH holds. `folder` is its own, `home` the profile. */
export const programFile = (folder: string, home: string) => typed(join(folder, PROGRAM), home);

const REMOVE = WINDOWS ? "Remove-Item" : "rm";

export const deleteProgram = (folder: string, home: string) =>
  `${REMOVE} ${programFile(folder, home)}`;

export const deleteData = WINDOWS ? "Remove-Item -Recurse ~\\.menisk" : "rm -r ~/.menisk";

export const deleteCopies = (paths: readonly string[]): string =>
  `${REMOVE} ${paths.map(quoted).join(WINDOWS ? ", " : " ")}`;
