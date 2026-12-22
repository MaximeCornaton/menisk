import type { System } from "../../domain/system.ts";

/** What `windowsEnd` asks of Windows about one process, by a handle: a stand-in in a test. */
export interface ProcessHandles {
  /** A handle that may end the process and read its times; undefined when it has ended or is not ours to end. */
  open(pid: number): bigint | undefined;
  /** When it started, as a look writes a start (see `startText`); undefined when Windows does not tell. */
  createdAt(handle: bigint): string | undefined;
  /** Ends it at once. */
  terminate(handle: bigint): void;
  close(handle: bigint): void;
}

/**
 * `System.end` of Windows, made by a factory function over the `ProcessHandles` port (the FFI one in `win32.ts`, or
 * a stand-in in a test): while the handle is open the pid cannot be given to another process, so the check of
 * the start and the end name the same process. Windows has no TERM: an ask ends at once as a force does. A `born`
 * that is undefined names no process, so nothing is ended for it.
 */
export const windowsEnd =
  (handles: ProcessHandles): System["end"] =>
  ({ pid, born }) => {
    if (born === undefined) return;
    const handle = handles.open(pid);
    if (handle === undefined) return;
    try {
      if (handles.createdAt(handle) === born) handles.terminate(handle);
    } finally {
      handles.close(handle);
    }
  };
