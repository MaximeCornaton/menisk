import type { Pressure } from "../../domain/queue.ts";
import { libSystem } from "./libsystem.ts";

export const PRESSURE_LEVEL: Record<number, Pressure> = {
  1: "normal",
  2: "warning",
  4: "critical",
};

export function sysctlNumber(name: string): number | undefined {
  const value = new Int32Array(1);
  const size = new BigUint64Array([BigInt(value.byteLength)]);
  const failed = libSystem.sysctlbyname(Buffer.from(`${name}\0`), value, size, null, 0) !== 0;
  return failed ? undefined : value[0];
}
