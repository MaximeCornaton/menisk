import { NANOSECONDS_PER_MILLISECOND } from "../../domain/units.ts";
import { NoAnswer } from "../no-answer.ts";
import { libSystem } from "./libsystem.ts";

/** `CLOCK_UPTIME_RAW` of <time.h>: the nanoseconds the machine has run since it started, which stop while it sleeps. */
const CLOCK_UPTIME_RAW = 8;

/** The awake clock of macOS, in whole milliseconds. */
export function awakeMilliseconds(): number {
  const nanoseconds = libSystem.clock_gettime_nsec_np(CLOCK_UPTIME_RAW);
  // The call answers 0 for a clock it does not know.
  if (nanoseconds === 0) throw new NoAnswer("macOS does not tell how long it has been awake");
  return Math.trunc(Number(nanoseconds) / NANOSECONDS_PER_MILLISECOND);
}
