import { dlopen, FFIType } from "bun:ffi";

const { ptr, u32, u64, u64_fast, i32 } = FFIType;

/**
 * The one load of libSystem, for everything that reads it: a second `dlopen` of the same library costs a
 * measurable part of a hook that runs before every command of an agent.
 */
export const { symbols: libSystem } = dlopen("/usr/lib/libSystem.B.dylib", {
  sysctlbyname: { args: [ptr, ptr, ptr, ptr, u64], returns: i32 },
  clock_gettime_nsec_np: { args: [u32], returns: u64_fast },
});
