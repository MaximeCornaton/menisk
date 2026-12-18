import { delimiter, join, normalize } from "node:path";
import { onWindows as WINDOWS } from "../adapters/system.ts";

/** Where the install puts the program, as a person types it. */
export const PROGRAM_FILE = WINDOWS ? "~\\.local\\bin\\menisk.exe" : "~/.local/bin/menisk";
export const PROGRAM_FOLDER = WINDOWS ? "~\\.local\\bin" : "~/.local/bin";

/**
 * The home the hook line reads: `$HOME`. Git Bash takes it from HOME when that is set (git often sets it to
 * a folder of its own), not from the profile, so the program goes there, and install.ps1 puts it in the same
 * place. Elsewhere HOME is the home.
 */
export function programHome(env: NodeJS.ProcessEnv, home: string): string {
  return WINDOWS && env.HOME ? env.HOME : home;
}

/** The program's folder as the Path of a Windows user says it: through %USERPROFILE% when it is below it. */
function inRegistry(folder: string, profile: string | undefined): string {
  return profile && folder.toLowerCase().startsWith(profile.toLowerCase())
    ? `%USERPROFILE%${folder.slice(profile.length)}`
    : folder;
}

/**
 * The PowerShell that adds the folder to the Path of the user: read as it is stored (`%VAR%` left unexpanded),
 * written back as an expandable string, and only when the folder is not there yet.
 */
export function pathCommand(folder: string, profile: string | undefined): string {
  const word = (text: string) => `'${text.replaceAll("'", "''")}'`;
  return [
    "$k = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true)",
    "$p = $k.GetValue('Path', '', 'DoNotExpandEnvironmentNames')",
    `$d = ${word(inRegistry(folder, profile))}`,
    `$f = ${word(folder)}`,
    "if (($p -split ';') -notcontains $d -and ($p -split ';') -notcontains $f) { $k.SetValue('Path', $(if ($p) { \"$d;$p\" } else { $d }), 'ExpandString') }",
    "$k.Close()",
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

/** `folder` is where the program lives (the home of `programHome`, then `.local/bin`). */
export const pathLine = (inPath: boolean, folder: string) =>
  inPath
    ? `${PROGRAM_FOLDER} is in your PATH.`
    : `${PROGRAM_FOLDER} is not in your PATH: ${pathAdvice(folder)}`;

export const deleteProgram = WINDOWS
  ? "To delete the program: Remove-Item ~\\.local\\bin\\menisk.exe"
  : "To delete the program: rm ~/.local/bin/menisk";

export const deleteData = WINDOWS
  ? "To delete its queue, history and rules: Remove-Item -Recurse ~\\.menisk"
  : "To delete its queue, history and rules: rm -r ~/.menisk";

/** One word for the shell of the person, whatever the path holds (a space in the folder of an agent). */
const quoted = (path: string): string =>
  WINDOWS ? `'${path.replaceAll("'", "''")}'` : `'${path.replaceAll("'", "'\\''")}'`;

export const deleteCopies = (paths: readonly string[]): string =>
  `To delete them: ${WINDOWS ? "Remove-Item" : "rm"} ${paths.map(quoted).join(WINDOWS ? ", " : " ")}`;
