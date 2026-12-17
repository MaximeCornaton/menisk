import { dlopen, FFIType } from "bun:ffi";
import type { Pressure } from "../../domain/queue.ts";

export const PRESSURE_LEVEL: Record<number, Pressure> = {
  1: "normal",
  2: "warning",
  4: "critical",
};

const { ptr, u64, i32 } = FFIType;
const { symbols: system } = dlopen("/usr/lib/libSystem.B.dylib", {
  sysctlbyname: { args: [ptr, ptr, ptr, ptr, u64], returns: i32 },
});

export function sysctlNumber(name: string): number | undefined {
  const value = new Int32Array(1);
  const size = new BigUint64Array([BigInt(value.byteLength)]);
  const failed = system.sysctlbyname(Buffer.from(`${name}\0`), value, size, null, 0) !== 0;
  return failed ? undefined : value[0];
}
