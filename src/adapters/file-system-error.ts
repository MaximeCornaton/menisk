/** A failure of the file system, the one that tells which with its code. */
export const isFileSystemError = (error: unknown): error is Error & { code: string } =>
  error instanceof Error && "code" in error && typeof error.code === "string";
