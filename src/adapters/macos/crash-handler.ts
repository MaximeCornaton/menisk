import { dlopen, FFIType } from "bun:ffi";
import { LIB_SYSTEM } from "./library.ts";

const { i32, u32 } = FFIType;

/**
 * `EXC_MASK_CRASH`, `EXC_MASK_RESOURCE` and `EXC_MASK_GUARD` of <mach/exception_types.h>: what a crash reporter listens
 * to. The faults that a debugger or a runtime handles (a bad access, a breakpoint) are left as they are.
 */
export const CRASHES = (1 << 10) | (1 << 11) | (1 << 12);
const NO_PORT = 0;
/** `EXCEPTION_DEFAULT`, with no state of the thread: with no port, neither is used. */
const BEHAVIOR = 1;
const NO_STATE = 0;

/**
 * Puts no port where that of a crash reporter is. The answer is not read: if the system refuses, the command runs as it
 * did before, and only one that crashes under a reporter that is broken can stay.
 */
export function leaveCrashHandler(): void {
  const { symbols } = dlopen(LIB_SYSTEM, {
    task_self_trap: { args: [], returns: u32 },
    task_set_exception_ports: { args: [u32, u32, u32, i32, i32], returns: i32 },
  });
  symbols.task_set_exception_ports(symbols.task_self_trap(), CRASHES, NO_PORT, BEHAVIOR, NO_STATE);
}
