import { lstatSync } from "node:fs";

/** What starts the codes of the runtime for a call that is wrong (`ERR_INVALID_ARG_TYPE`): a bug, not an answer. */
const OF_THE_RUNTIME = "ERR_";

/** A failure that tells which it is with its code, as the file system raises it (SQLite too). */
export const isFileSystemError = (error: unknown): error is Error & { code: string } =>
  error instanceof Error &&
  "code" in error &&
  typeof error.code === "string" &&
  !error.code.startsWith(OF_THE_RUNTIME);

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
function nothingLiesAt(path: string): boolean {
  try {
    lstatSync(path);
    return false;
  } catch (error) {
    return isImpossiblePath(error);
  }
}

/**
 * What `read` gives of a file that may not be there, undefined when it is not. "Not there" is believed only when nothing
 * lies at `path`. When something does, it appeared since, or it is a link that leads nowhere: the second reading is the
 * answer, its error included. Read first and check after: a file that an editor replaces in two steps would be missing
 * between a check and its reading.
 */
export function readIfThere<Content>(
  path: string,
  read: (path: string) => Content,
): Content | undefined {
  try {
    return read(path);
  } catch (error) {
    if (!isImpossiblePath(error)) throw error;
    return nothingLiesAt(path) ? undefined : read(path);
  }
}
