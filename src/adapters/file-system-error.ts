import { lstatSync } from "node:fs";

/** A failure that tells which it is with its code, as the file system raises it (SQLite too). */
export const isFileSystemError = (error: unknown): error is Error & { code: string } =>
  error instanceof Error && "code" in error && typeof error.code === "string";

/** The one sentence of what the system refuses to read. */
export const cannotBeRead = (path: string, { code }: { code: string }): string =>
  `${path} cannot be read (${code})`;

/** The codes of a path that ends nowhere: it is not there, or a file stands where a folder should. */
const NOWHERE: readonly string[] = ["ENOENT", "ENOTDIR"];
/** The codes that say nothing can lie at this path: it ends nowhere, or links go round. */
const NOTHING_CAN_LIE: readonly string[] = [...NOWHERE, "ELOOP"];

export const endsNowhere = (error: unknown): boolean =>
  isFileSystemError(error) && NOWHERE.includes(error.code);

export const isImpossiblePath = (error: unknown): boolean =>
  isFileSystemError(error) && NOTHING_CAN_LIE.includes(error.code);

/** Whether nothing at all lies at `path`: a link that leads nowhere, or round, is something a person put there. */
export function nothingLiesAt(path: string): boolean {
  try {
    lstatSync(path);
    return false;
  } catch (error) {
    return isImpossiblePath(error);
  }
}
