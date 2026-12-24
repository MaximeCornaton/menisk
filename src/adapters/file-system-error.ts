/** A failure that tells which it is with its code, as the file system raises it (SQLite too). */
export const isFileSystemError = (error: unknown): error is Error & { code: string } =>
  error instanceof Error && "code" in error && typeof error.code === "string";

/** The one sentence of what the system refuses to read. */
export const cannotBeRead = (path: string, { code }: { code: string }): string =>
  `${path} cannot be read (${code})`;

/** The codes that say nothing can lie at this path: it is not there, a file stands where a folder should, or links go round. */
const NOTHING_CAN_LIE = new Set(["ENOENT", "ENOTDIR", "ELOOP"]);

export const isImpossiblePath = (error: unknown): boolean =>
  isFileSystemError(error) && NOTHING_CAN_LIE.has(error.code);
