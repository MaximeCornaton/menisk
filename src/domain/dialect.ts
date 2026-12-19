import { below } from "./folder.ts";

/** What a person types to Menisk's own shell, and how the system writes a path: one value per system. */
export interface Dialect {
  /** The file name of the program. */
  program: string;
  /** Whether the hook line of any agent is read by a shell with `sh` syntax here (else only agents that say they run one). */
  shellHooks: boolean;
  /**
   * The home that the shell of the hook reads as `$HOME`, which is where the program goes: `home` is the home of the
   * person, `exists` tells whether a folder is there. Pure: the caller reads the disk.
   */
  hookHome(
    env: Readonly<Record<string, string | undefined>>,
    home: string,
    exists: (folder: string) => boolean,
  ): string;
  /** One word for the shell of the person, whatever the path holds (a space in the folder of an agent). */
  quote(path: string): string;
  /** The part of `path` below `folder`, from its separator on, or undefined: one rule for every place that tells a path as `~`. */
  below(path: string, folder: string): string | undefined;
  /** A path as the person types it: through `~` when it is below the home, whole when it is not. */
  typed(path: string, home: string): string;
  /** What to do when the folder of the program is not in the PATH: the words, then the command that does it. */
  pathAdvice(folder: string, profile: string | undefined): { say: string; command: string };
  /** The command that deletes these paths, each already written as the shell reads it (`typed` or `quote`). */
  remove(words: readonly string[]): string;
  /** The command that deletes the data of Menisk. */
  removeData: string;
}

const doubled = (text: string): string => `'${text.replaceAll("'", "''")}'`;

export const posixDialect: Dialect = {
  program: "menisk",
  shellHooks: true,
  hookHome: (_, home) => home,
  quote: (path) => `'${path.replaceAll("'", "'\\''")}'`,
  below: (path, folder) => below(path, folder, false),
  typed(path, home) {
    const rest = below(path, home, false);
    return rest === undefined ? path : `~${rest}`;
  },
  pathAdvice: () => ({
    say: "Add this to your shell profile: ",
    command: 'export PATH="$HOME/.local/bin:$PATH"',
  }),
  remove: (words) => `rm ${words.join(" ")}`,
  removeData: "rm -r ~/.menisk",
};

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
  return [
    "$k = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true)",
    "$p = $k.GetValue('Path', '', 'DoNotExpandEnvironmentNames')",
    `$d = ${doubled(inRegistry(folder, profile))}`,
    `$f = ${doubled(folder)}`,
    // Deleting a variable that is not there writes nothing, and tells every window that the environment changed.
    "if (($p -split ';') -notcontains $d -and ($p -split ';') -notcontains $f) { $k.SetValue('Path', $(if ($p) { \"$d;$p\" } else { $d }), 'ExpandString'); $k.Close(); [Environment]::SetEnvironmentVariable('MENISK_NOTIFY', $null, 'User') } else { $k.Close() }",
  ].join("; ");
}

export const windowsDialect: Dialect = {
  program: "menisk.exe",
  shellHooks: false,
  // Git Bash takes HOME from the environment when it is set (git often sets it to a folder of its own), else
  // %HOMEDRIVE%%HOMEPATH% when that folder exists (a network home), else the profile. install.ps1 follows the same
  // order: tests/install-ps1.test.ts holds the two together.
  hookHome(env, home, exists) {
    if (env.HOME) return env.HOME;
    const network = env.HOMEDRIVE && env.HOMEPATH ? `${env.HOMEDRIVE}${env.HOMEPATH}` : "";
    return network && exists(network) ? network : home;
  },
  quote: doubled,
  below: (path, folder) => below(path, folder, true),
  typed(path, home) {
    const rest = below(path, home, true);
    // PowerShell reads `~` as the profile; a folder that is not below it (git set HOME) is typed whole.
    return rest === undefined ? doubled(path) : `~${rest}`;
  },
  pathAdvice: (folder, profile) => ({
    say: "Run this in PowerShell, then open a new terminal: ",
    command: pathCommand(folder, profile),
  }),
  remove: (words) => `Remove-Item ${words.join(", ")}`,
  removeData: "Remove-Item -Recurse ~\\.menisk",
};
