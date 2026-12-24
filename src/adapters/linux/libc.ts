import { NoAnswer } from "../no-answer.ts";

/** The C library under its names: glibc, then musl of each architecture. The first that loads is kept. */
const LIBC_NAMES = ["libc.so.6", "libc.musl-x86_64.so.1", "libc.musl-aarch64.so.1"];

/**
 * What `load` binds of the C library of this Linux, under the first of its names that loads. `purpose` says what the
 * library is wanted for, in the error of a system that has none.
 */
export function fromLibc<Calls>(load: (name: string) => Calls, purpose: string): Calls {
  for (const name of LIBC_NAMES) {
    try {
      return load(name);
    } catch {
      // Not the library of this system: the next name.
    }
  }
  throw new NoAnswer(`Linux has no C library to ${purpose}`);
}
