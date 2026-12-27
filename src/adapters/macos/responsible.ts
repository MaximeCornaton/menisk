import { dlopen, FFIType } from "bun:ffi";
import { pathOf } from "./libproc.ts";
import { LIB_SYSTEM } from "./library.ts";

const { i32 } = FFIType;

/**
 * The call by which macOS itself knows whose permissions a program uses. It is in no header: a macOS without it is one
 * that names nobody.
 */
function responsibleCall(): (pid: number) => number {
  try {
    return dlopen(LIB_SYSTEM, {
      responsibility_get_pid_responsible_for_pid: { args: [i32], returns: i32 },
    }).symbols.responsibility_get_pid_responsible_for_pid;
  } catch {
    return () => NOBODY;
  }
}
/** What the call answers of a process that is not there. */
const NOBODY = -1;

let call: ReturnType<typeof responsibleCall> | undefined;

/** The process that macOS holds responsible for this one: the application it was started from, or itself. */
export function answersFor(pid: number): number | undefined {
  call ??= responsibleCall();
  const responsible = call(pid);
  return responsible > 0 ? responsible : undefined;
}

/** The application a program was started from, while it is open. */
export const appOf = (pid: number): string | undefined => appAbove(pid, answersFor(pid), pathOf);

/**
 * The name a person knows an application by: that of the outermost bundle, since an application holds others. None for
 * a program that answers for itself, which nothing above can free.
 */
export function appAbove(
  pid: number,
  responsible: number | undefined,
  pathOf: (pid: number) => string,
): string | undefined {
  if (responsible === undefined || responsible === pid) return undefined;
  return /\/([^/]+)\.app\//.exec(pathOf(responsible))?.[1];
}
