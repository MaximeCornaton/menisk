import { delimiter, join, normalize } from "node:path";
import { onWindows as WINDOWS } from "../adapters/system.ts";
import { tilde } from "./format.ts";

/**
 * A path of the program as the person types it: through `~` when it is below the home of the profile (PowerShell
 * reads `~` there), whole when it is not, which is the case when git has set HOME to a folder of its own.
 */
function shown(path: string, home: string): string {
  const short = tilde(path, home);
  return short === path && WINDOWS ? quoted(path) : short;
}

const PROGRAM = WINDOWS ? "menisk.exe" : "menisk";

/** The program's folder as the Path of a Windows user says it: through %USERPROFILE% when it is below it. */
function inRegistry(folder: string, profile: string | undefined): string {
  return profile && folder.toLowerCase().startsWith(profile.toLowerCase())
    ? `%USERPROFILE%${folder.slice(profile.length)}`
    : folder;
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

const pathAdvice = (folder: string) =>
  WINDOWS
    ? `run this in PowerShell, then open a new terminal: ${pathCommand(folder, process.env.USERPROFILE)}`
    : 'add this to your shell profile: export PATH="$HOME/.local/bin:$PATH"';

/** The folder of the program is one of those the PATH names. */
export function isInPath(path: string | undefined, home: string): boolean {
  const same = (folder: string) => (WINDOWS ? normalize(folder).toLowerCase() : normalize(folder));
  const wanted = same(join(home, ".local", "bin"));
  return (path ?? "")
    .split(delimiter)
    .filter(Boolean)
    .some((folder) => same(folder).replace(/[\\/]$/, "") === wanted);
}

/** `folder` is where the program lives (the home of `programHome`, then `.local/bin`); `home` is the profile. */
export const pathLine = (inPath: boolean, folder: string, home: string) =>
  inPath
    ? `${shown(folder, home)} is in your PATH.`
    : `${shown(folder, home)} is not in your PATH: ${pathAdvice(folder)}`;

/** The program, by the name that works whatever the PATH holds. */
export const programFile = (folder: string, home: string) => shown(join(folder, PROGRAM), home);

export const deleteProgram = (folder: string, home: string) =>
  `To delete the program: ${WINDOWS ? "Remove-Item" : "rm"} ${programFile(folder, home)}`;

export const deleteData = WINDOWS
  ? "To delete its queue, history and rules: Remove-Item -Recurse ~\\.menisk"
  : "To delete its queue, history and rules: rm -r ~/.menisk";

/** One word for the shell of the person, whatever the path holds (a space in the folder of an agent). */
const quoted = (path: string): string =>
  WINDOWS ? `'${path.replaceAll("'", "''")}'` : `'${path.replaceAll("'", "'\\''")}'`;

export const deleteCopies = (paths: readonly string[]): string =>
  `To delete them: ${WINDOWS ? "Remove-Item" : "rm"} ${paths.map(quoted).join(WINDOWS ? ", " : " ")}`;
