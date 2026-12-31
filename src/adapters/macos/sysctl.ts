import { constants } from "node:os";
import type { Pressure } from "../../domain/queue.ts";
import { NoAnswer, RefusedFact } from "../no-answer.ts";
import { errnoAt } from "../posix/errno.ts";
import { epochMicroseconds, LITTLE_ENDIAN } from "./libproc.ts";
import { libSystem } from "./libsystem.ts";

/** `struct timeval` of <sys/time.h>: seconds in 8 bytes, then microseconds in 4 and 4 of padding. */
const TIMEVAL = { size: 16, seconds: 0, microseconds: 8 };
/** The `errno` of a name that asking again does not change: a sandbox refuses it, or this macOS has none. */
const FOR_GOOD: readonly (number | undefined)[] = [constants.errno.EPERM, constants.errno.ENOENT];

export const PRESSURE_LEVEL: Record<number, Pressure> = {
  1: "normal",
  2: "warning",
  4: "critical",
};

/** `fact` names what is asked, for the sentence of a refusal. */
export function sysctlNumber(name: string, fact: string): number | undefined {
  const value = new Int32Array(1);
  return isRead(name, value, fact) ? value[0] : undefined;
}

/**
 * When the machine started, in microseconds since the epoch. macOS moves it with the clock when the clock is set, and
 * not while the machine sleeps.
 */
export function bootTime(): bigint {
  const value = new Uint8Array(TIMEVAL.size);
  if (!isRead("kern.boottime", value, "when it started")) {
    throw new NoAnswer("macOS does not tell when it started");
  }
  const fields = new DataView(value.buffer);
  return epochMicroseconds(
    fields.getBigInt64(TIMEVAL.seconds, LITTLE_ENDIAN),
    BigInt(fields.getInt32(TIMEVAL.microseconds, LITTLE_ENDIAN)),
  );
}

/** Fills `value` with what `sysctl` says of this name; false when it says nothing this time. */
function isRead(name: string, value: Int32Array | Uint8Array, fact: string): boolean {
  const size = new BigUint64Array([BigInt(value.byteLength)]);
  if (libSystem.sysctlbyname(Buffer.from(`${name}\0`), value, size, null, 0) === 0) return true;
  if (FOR_GOOD.includes(errnoAt(libSystem.__error))) {
    throw new RefusedFact(`macOS refuses to tell ${fact}`);
  }
  return false;
}
