import { FFIType, type Pointer, read } from "bun:ffi";
import { closeSync, openSync } from "node:fs";
import { constants } from "node:os";
import type { PlaceBeside } from "../../domain/place-beside.ts";

const { i32, ptr } = FFIType;

/** `flock` of <sys/file.h>, as `dlopen` binds it. */
export const FLOCK = { args: [i32, i32], returns: i32 } as const;
/** What gives where the C library keeps `errno`: each system has its own name for it. */
export const ERRNO_LOCATION = { args: [], returns: ptr } as const;

export interface FlockCalls {
  flock: (descriptor: number, operation: number) => number;
  /** Where the `errno` of the last call lies. */
  errnoLocation: () => Pointer | bigint | null;
}

/** `LOCK_EX | LOCK_NB` of <sys/file.h>, the same on macOS and Linux: exclusive, and answered at once. */
const EXCLUSIVE_AT_ONCE = 2 | 4;
/** What `flock` answers when the lock is taken. */
const DONE = 0;

/** `bun:ffi` does not give `errno` with an answer: it is read where it lies, right after the call that failed. */
function errnoOf(calls: FlockCalls): number | undefined {
  const location = calls.errnoLocation();
  return typeof location === "number" ? read.i32(location) : undefined;
}

/**
 * The place beside the queue as a lock of the system on `folder` itself, which needs no write and no free byte. The
 * descriptor is opened read only, is not inherited by the commands started, and is kept for the life of the process
 * once the lock is taken. Each ask opens the folder anew, so that a folder made again is the one that is locked.
 * `load` binds the C library at the first ask: nothing is loaded while the queue answers.
 */
export function placeBesideOf(load: () => FlockCalls, folder: string): PlaceBeside {
  let calls: FlockCalls | undefined;
  return {
    take: () => {
      let descriptor: number;
      try {
        calls ??= load();
        descriptor = openSync(folder, "r");
      } catch {
        // No C library, or no folder that can be read: there is no place to hold.
        return "impossible";
      }
      if (calls.flock(descriptor, EXCLUSIVE_AT_ONCE) === DONE) return "taken";
      const refused = errnoOf(calls);
      closeSync(descriptor);
      return refused === constants.errno.EWOULDBLOCK ? "held" : "impossible";
    },
  };
}
