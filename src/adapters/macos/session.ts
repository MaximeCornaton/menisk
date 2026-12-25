import { dlopen } from "bun:ffi";
import { NoAnswer } from "../no-answer.ts";
import { askedPlace, SESSION_CALLS } from "../posix/session-calls.ts";
import type { Place } from "../posix/sessions.ts";
import { parentOf } from "./libproc.ts";
import { LIB_SYSTEM } from "./library.ts";

const { symbols: libc } = dlopen(LIB_SYSTEM, SESSION_CALLS);

/**
 * Its session, its group and its parent, through `getsid(2)` and `getpgid(2)`: `ps` has no keyword for the session,
 * and `proc_bsdinfo` holds the group only. Undefined for a process that has ended, a zombie included
 * (it holds nothing), and for pid 0, whose session is the caller's own: `getsid(0)` is not the kernel's.
 */
export function placeOf(pid: number): Place | undefined {
  const parent = pid <= 0 ? undefined : parentOf(pid);
  if (parent === undefined) return undefined;
  const place = askedPlace(libc, pid, parent);
  if (place) return place;
  // It lived a moment ago: it ended in between, or macOS refuses to tell. Never read as "not in it".
  if (parentOf(pid) === undefined) return undefined;
  throw new NoAnswer(`macOS does not tell the session of process ${pid}`);
}
