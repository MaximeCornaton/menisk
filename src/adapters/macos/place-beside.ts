import { dlopen } from "bun:ffi";
import { ERRNO_LOCATION } from "../posix/errno.ts";
import { FLOCK, type FlockCalls, placeBesideOf } from "../posix/place-beside.ts";
import { LIB_SYSTEM } from "./library.ts";

function flockCalls(): FlockCalls {
  const { symbols } = dlopen(LIB_SYSTEM, { flock: FLOCK, __error: ERRNO_LOCATION });
  return { flock: symbols.flock, errnoLocation: symbols.__error };
}

export const placeBeside = (folder: string) => placeBesideOf(flockCalls, folder);
