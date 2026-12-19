import { delimiter, join } from "node:path";
import { dialect as here } from "../adapters/system.ts";
import type { Dialect } from "../domain/dialect.ts";
import { type Inline, v } from "./terminal/blocks.ts";

export const PROGRAM = here.program;

/** One word for the shell of the person, whatever the path holds. */
export const quoted = (path: string, dialect: Dialect = here): string => dialect.quote(path);

/** What to do when the folder of the program is not in the PATH. */
export const pathAdvice = (folder: string, dialect: Dialect = here): Inline => {
  const { say, command } = dialect.pathAdvice(folder, process.env.USERPROFILE);
  return [say, v.name(command)];
};

/** The folder of the program is one of those the PATH names. */
export function isInPath(
  path: string | undefined,
  folder: string,
  dialect: Dialect = here,
): boolean {
  return (path ?? "")
    .split(delimiter)
    .filter(Boolean)
    .some((entry) => dialect.below(entry, folder) === "");
}

/** The program, by the name that works whatever the PATH holds. `folder` is its own, `home` the profile. */
export const programFile = (folder: string, home: string, dialect: Dialect = here) =>
  dialect.typed(join(folder, dialect.program), home);

/**
 * The program, and the copies an update moved aside (a running program cannot be overwritten, only renamed; a
 * copy still running when the install ended is deleted by the next one). `leftovers` are their file names.
 */
export const deleteProgram = (
  folder: string,
  home: string,
  dialect: Dialect = here,
  leftovers: readonly string[] = [],
) =>
  dialect.remove(
    [dialect.program, ...leftovers].map((name) => dialect.typed(join(folder, name), home)),
  );

/** The files an update of the program leaves in its folder, by the name install.ps1 gives them. */
export const LEFTOVER = /^\.menisk-old-[0-9a-f]+\.exe$/;

export const deleteData = here.removeData;

export const deleteCopies = (paths: readonly string[], dialect: Dialect = here): string =>
  dialect.remove(paths.map(dialect.quote));
