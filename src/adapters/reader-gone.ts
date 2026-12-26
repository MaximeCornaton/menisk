import { isFileSystemError } from "./file-system-error.ts";

/**
 * What a write says when the other end of a pipe or of a socket has gone. Not `EIO`: a terminal that was closed says it,
 * with nobody left to read a message, but so does a file whose disk fails, and that loss has to be told.
 */
const GONE: readonly string[] = ["EPIPE", "ECONNRESET", "ENOTCONN"];

/** Whether a write failed because nobody is there to read it any more, which is not a failure to report. */
export const readerGone = (error: unknown): boolean =>
  isFileSystemError(error) && GONE.includes(error.code);
