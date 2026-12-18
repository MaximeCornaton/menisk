import { delimiter, join, normalize } from "node:path";

const WINDOWS = process.platform === "win32";

/** Where the install puts the program, as a person types it. */
export const PROGRAM_FILE = WINDOWS ? "~\\.local\\bin\\menisk.exe" : "~/.local/bin/menisk";
export const PROGRAM_FOLDER = WINDOWS ? "~\\.local\\bin" : "~/.local/bin";

const PATH_ADVICE = WINDOWS
  ? 'run this in PowerShell, then open a new terminal: [Environment]::SetEnvironmentVariable("Path", "$env:USERPROFILE\\.local\\bin;" + [Environment]::GetEnvironmentVariable("Path", "User"), "User")'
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

export const pathLine = (inPath: boolean) =>
  inPath
    ? `${PROGRAM_FOLDER} is in your PATH.`
    : `${PROGRAM_FOLDER} is not in your PATH: ${PATH_ADVICE}`;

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
