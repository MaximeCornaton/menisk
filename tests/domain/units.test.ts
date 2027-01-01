import { expect, test } from "bun:test";
import * as units from "../../src/domain/units.ts";

// The one place their size is written a second time: every other test takes the constants it checks.
test("each unit of time and of memory has its size", () => {
  expect({ ...units }).toEqual({
    SECOND: 1_000,
    MINUTE: 60_000,
    HOUR: 3_600_000,
    DAY: 86_400_000,
    NANOSECONDS_PER_MILLISECOND: 1_000_000,
    MICROSECONDS_PER_SECOND: 1_000_000n,
    MICROSECONDS_PER_MILLISECOND: 1_000n,
    BYTES_PER_KB: 1_024,
    BYTES_PER_GB: 1_073_741_824,
  });
});
