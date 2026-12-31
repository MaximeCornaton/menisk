import { dlopen } from "bun:ffi";
import { ERRNO_LOCATION } from "../posix/errno.ts";
import { FLOCK, type FlockCalls, placeBesideOf } from "../posix/place-beside.ts";
import { fromLibc } from "./libc.ts";

function flockCalls(): FlockCalls {
  const { symbols } = fromLibc(
    (name) => dlopen(name, { flock: FLOCK, __errno_location: ERRNO_LOCATION }),
    "hold the place beside the queue",
  );
  return { flock: symbols.flock, errnoLocation: symbols.__errno_location };
}

export const placeBeside = (folder: string) => placeBesideOf(flockCalls, folder);
