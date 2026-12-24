import type { Pressure } from "../../domain/queue.ts";
import { NoAnswer } from "../no-answer.ts";
import { epochMicroseconds, LITTLE_ENDIAN } from "./libproc.ts";
import { libSystem } from "./libsystem.ts";

/** `struct timeval` of <sys/time.h>: seconds in 8 bytes, then microseconds in 4 and 4 of padding. */
const TIMEVAL = { size: 16, seconds: 0, microseconds: 8 };

export const PRESSURE_LEVEL: Record<number, Pressure> = {
  1: "normal",
  2: "warning",
  4: "critical",
};

export function sysctlNumber(name: string): number | undefined {
  const value = new Int32Array(1);
  return isRead(name, value) ? value[0] : undefined;
}

/**
 * When the machine started, in microseconds since the epoch. macOS moves it with the clock when the clock is set, and
 * not while the machine sleeps.
 */
export function bootTime(): bigint {
  const value = new Uint8Array(TIMEVAL.size);
  if (!isRead("kern.boottime", value)) throw new NoAnswer("macOS does not tell when it started");
  const fields = new DataView(value.buffer);
  return epochMicroseconds(
    fields.getBigInt64(TIMEVAL.seconds, LITTLE_ENDIAN),
    BigInt(fields.getInt32(TIMEVAL.microseconds, LITTLE_ENDIAN)),
  );
}

/** Fills `value` with what `sysctl` says of this name; false when it says nothing. */
function isRead(name: string, value: Int32Array | Uint8Array): boolean {
  const size = new BigUint64Array([BigInt(value.byteLength)]);
  return libSystem.sysctlbyname(Buffer.from(`${name}\0`), value, size, null, 0) === 0;
}
