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

export const deleteProgram = (folder: string, home: string, dialect: Dialect = here) =>
  dialect.remove([programFile(folder, home, dialect)]);

export const deleteData = here.removeData;

export const deleteCopies = (paths: readonly string[], dialect: Dialect = here): string =>
  dialect.remove(paths.map(dialect.quote));
