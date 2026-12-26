/** What a write says when the other end has gone: a pipe, a socket, or (`EIO`) a terminal that was closed. */
const GONE = new Set(["EPIPE", "ECONNRESET", "ENOTCONN", "EIO"]);

/** Whether a write failed because nobody is there to read it any more, which is not a failure to report. */
export const readerGone = (error: unknown): boolean =>
  error instanceof Error && "code" in error && GONE.has(String(error.code));
