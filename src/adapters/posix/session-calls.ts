import { FFIType } from "bun:ffi";
import type { Place } from "./sessions.ts";

const { i32 } = FFIType;

/** `getsid(2)` and `getpgid(2)`, as `dlopen` binds them. */
export const SESSION_CALLS = {
  getsid: { args: [i32], returns: i32 },
  getpgid: { args: [i32], returns: i32 },
} as const;

export interface SessionCalls {
  getsid(pid: number): number;
  getpgid(pid: number): number;
}

/** A process as these calls place it, with the parent its system told; undefined when they do not tell both. */
export function askedPlace(
  calls: SessionCalls,
  pid: number,
  parent: number | undefined,
): Place | undefined {
  const session = calls.getsid(pid);
  const group = calls.getpgid(pid);
  return session > 0 && group > 0 ? { session, group, parent } : undefined;
}
