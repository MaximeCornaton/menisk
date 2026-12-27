import { dlopen, FFIType } from "bun:ffi";
import { pathOf } from "./libproc.ts";
import { LIB_SYSTEM } from "./library.ts";

const { i32 } = FFIType;

/**
 * The call by which macOS itself knows whose permissions a program uses. It is in no header, so a macOS without it is
 * one that names no application.
 */
function responsibleCall(): (pid: number) => number {
  try {
    return dlopen(LIB_SYSTEM, {
      responsibility_get_pid_responsible_for_pid: { args: [i32], returns: i32 },
    }).symbols.responsibility_get_pid_responsible_for_pid;
  } catch {
    return (pid) => pid;
  }
}

let responsibleFor: ReturnType<typeof responsibleCall> | undefined;

/** The application a program was started from, while it is open; undefined for a program that answers for itself. */
export function appOf(pid: number): string | undefined {
  responsibleFor ??= responsibleCall();
  const app = responsibleFor(pid);
  return app > 0 && app !== pid ? appNamedIn(pathOf(app)) : undefined;
}

/** The name a person knows it by: that of the outermost bundle, since an application holds others. */
export function appNamedIn(path: string): string | undefined {
  return /\/([^/]+)\.app\//.exec(path)?.[1];
}
