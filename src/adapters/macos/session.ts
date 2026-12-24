import { dlopen, FFIType } from "bun:ffi";
import { NoAnswer } from "../no-answer.ts";
import type { Place } from "../posix/sessions.ts";
import { parentOf } from "./libproc.ts";
import { LIB_SYSTEM } from "./library.ts";

const { i32 } = FFIType;
const { symbols: libc } = dlopen(LIB_SYSTEM, {
  getsid: { args: [i32], returns: i32 },
  getpgid: { args: [i32], returns: i32 },
});

/**
 * Its session, its group and its parent, through `getsid(2)` and `getpgid(2)`: `ps` has no keyword for the session,
 * and `proc_bsdinfo` holds the group only. Undefined for a process that has ended, a zombie included
 * (it holds nothing), and for pid 0, whose session is the caller's own: `getsid(0)` is not the kernel's.
 */
export function placeOf(pid: number): Place | undefined {
  const parent = pid <= 0 ? undefined : parentOf(pid);
  if (parent === undefined) return undefined;
  const session = libc.getsid(pid);
  const group = libc.getpgid(pid);
  if (session > 0 && group > 0) return { session, group, parent };
  // It lived a moment ago: it ended in between, or macOS refuses to tell. Never read as "not in it".
  if (parentOf(pid) === undefined) return undefined;
  throw new NoAnswer(`macOS does not tell the session of process ${pid}`);
}
