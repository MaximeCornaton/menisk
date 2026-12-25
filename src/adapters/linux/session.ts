import { dlopen } from "bun:ffi";
import { SESSION_CALLS, type SessionCalls } from "../posix/session-calls.ts";
import { fromLibc } from "./libc.ts";

const load = () =>
  fromLibc((name) => dlopen(name, SESSION_CALLS).symbols, "ask the session of a process");

let libc: SessionCalls | undefined;
const bound = () => {
  libc ??= load();
  return libc;
};

/** The calls of the C library, which is loaded at the first ask: /proc tells of every process that is not hidden. */
export const sessionCalls: SessionCalls = {
  getsid: (pid) => bound().getsid(pid),
  getpgid: (pid) => bound().getpgid(pid),
};
