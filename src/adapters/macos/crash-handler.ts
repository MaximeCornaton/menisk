import { dlopen, FFIType } from "bun:ffi";
import { LIB_SYSTEM } from "./library.ts";

const { i32, u32 } = FFIType;

/**
 * `EXC_MASK_CRASH`, `EXC_MASK_RESOURCE` and `EXC_MASK_GUARD` of <mach/exception_types.h>: what a crash reporter listens
 * to. The faults that a debugger or a runtime handles (a bad access, a breakpoint) are left as they are.
 */
const CRASHES = (1 << 10) | (1 << 11) | (1 << 12);
const NO_PORT = 0;
/** Of <mach/exception_types.h>: the port is told of the exception, with no state of the thread. */
export const EXCEPTION_DEFAULT = 1;
export const NO_STATE = 0;
/** The calls of <mach/task.h> that say which port is told of the exceptions of a process, as `dlopen` binds them. */
export const EXCEPTION_PORTS = {
  task_self_trap: { args: [], returns: u32 },
  task_set_exception_ports: { args: [u32, u32, u32, i32, i32], returns: i32 },
} as const;

/**
 * Puts no port where that of a crash reporter is. The answer is not read: if the system refuses, the command runs as it
 * did before, and only one that crashes under a reporter that is broken can stay.
 */
export function leaveCrashHandler(): void {
  const { symbols } = dlopen(LIB_SYSTEM, EXCEPTION_PORTS);
  const self = symbols.task_self_trap();
  symbols.task_set_exception_ports(self, CRASHES, NO_PORT, EXCEPTION_DEFAULT, NO_STATE);
}
