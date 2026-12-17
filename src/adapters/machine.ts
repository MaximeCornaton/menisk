import { dlopen, FFIType } from "bun:ffi";
import { totalmem } from "node:os";
import type { Machine, Pressure } from "../domain/queue.ts";
import { NoAnswer } from "./no-answer.ts";

const BYTES_PER_GB = 1024 ** 3;
const PRESSURE: Record<number, Pressure> = { 1: "normal", 2: "warning", 4: "critical" };
const PRESSURE_LEVEL = Buffer.from("kern.memorystatus_vm_pressure_level\0");

const { ptr, u64, i32 } = FFIType;
const { symbols: system } = dlopen("/usr/lib/libSystem.B.dylib", {
  sysctlbyname: { args: [ptr, ptr, ptr, ptr, u64], returns: i32 },
});

export function readMachine(): Machine {
  return { memory: totalmem() / BYTES_PER_GB, pressure: readPressure() };
}

function readPressure(): Pressure {
  const level = new Int32Array(1);
  const size = new BigUint64Array([BigInt(level.byteLength)]);
  const failed = system.sysctlbyname(PRESSURE_LEVEL, level, size, null, 0) !== 0;
  const pressure = failed ? undefined : PRESSURE[level[0] ?? 0];
  if (!pressure) throw new NoAnswer(`macOS does not tell its memory pressure (${level[0]})`);
  return pressure;
}
