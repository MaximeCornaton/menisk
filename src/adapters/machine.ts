import { dlopen, FFIType } from "bun:ffi";
import { totalmem } from "node:os";
import { type Capacity, capacityOf } from "../domain/machine.ts";
import type { Machine, Pressure } from "../domain/queue.ts";
import { NoAnswer } from "./no-answer.ts";

const BYTES_PER_GB = 1024 ** 3;
const PRESSURE: Record<number, Pressure> = { 1: "normal", 2: "warning", 4: "critical" };

const { ptr, u64, i32 } = FFIType;
const { symbols: system } = dlopen("/usr/lib/libSystem.B.dylib", {
  sysctlbyname: { args: [ptr, ptr, ptr, ptr, u64], returns: i32 },
});

export function readMachine(): Machine {
  return { capacity: readCapacity(), pressure: readPressure() };
}

export function readCapacity(): Capacity {
  const cores = readNumber("hw.physicalcpu");
  if (!cores) throw new NoAnswer("macOS does not tell its number of cores");
  return capacityOf({ memory: totalmem() / BYTES_PER_GB, cores });
}

function readPressure(): Pressure {
  const level = readNumber("kern.memorystatus_vm_pressure_level");
  const pressure = PRESSURE[level ?? 0];
  if (!pressure) throw new NoAnswer(`macOS does not tell its memory pressure (${level})`);
  return pressure;
}

function readNumber(name: string): number | undefined {
  const value = new Int32Array(1);
  const size = new BigUint64Array([BigInt(value.byteLength)]);
  const failed = system.sysctlbyname(Buffer.from(`${name}\0`), value, size, null, 0) !== 0;
  return failed ? undefined : value[0];
}
