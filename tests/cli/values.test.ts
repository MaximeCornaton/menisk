import { describe, expect, test } from "bun:test";
import { forAgent } from "../../src/cli/terminal/agent-line.ts";
import { v } from "../../src/cli/terminal/blocks.ts";
import { duration, money, percent, size } from "../../src/cli/terminal/values.ts";
import { waitLine } from "../../src/cli/wait-line.ts";
import type { WaitReason } from "../../src/domain/queue.ts";

describe("the one home of every unit", () => {
  test("durations, for a person and for a pipe", () => {
    expect(duration(4_000, "person")).toBe("4s");
    expect(duration(252_000, "person")).toBe("4m 12s");
    expect(duration(252_000, "pipe")).toBe("4m12s");
    expect(duration(3_900_000, "person")).toBe("1h 05m");
  });

  test("minutes keep one decimal under ten: a limit of 0.1 is not 0", () => {
    expect([0.1, 0.5, 2.5, 5, 9.96, 10, 30].map((n) => forAgent([v.minutes(n)]))).toEqual([
      "0.1min",
      "0.5min",
      "2.5min",
      "5min",
      "10min",
      "10min",
      "30min",
    ]);
  });

  test("sizes in GB with one decimal, ~ for an expected one and + for a minimum", () => {
    expect(size(4, "person")).toBe("4.0 GB");
    expect(size(4, "pipe")).toBe("4.0GB");
    expect(size(4, "person", "expected")).toBe("~4.0 GB");
    expect(size(4, "person", "minimum")).toBe("4.0 GB+");
    expect(size(4, "pipe", "minimum")).toBe("4.0GB+");
    expect(size(0.05, "pipe", "minimum")).toBe("0.1GB+");
    expect(size(0.04, "pipe")).toBe("0.0GB");
  });

  test("money keeps cents under 100 dollars", () => {
    expect(money(3.456, "person")).toBe("$3.46");
    expect(money(1234, "person")).toBe("$1,234");
  });

  test("a share is never rounded to nothing or to everything it is not", () => {
    expect(percent(0, 10)).toBe("0%");
    expect(percent(1, 1000)).toBe("<1%");
    expect(percent(999, 1000)).toBe("99%");
    expect(percent(10, 10)).toBe("100%");
    // A share of nothing is not 0%: there is nothing it could be a share of.
    expect(percent(0, 0)).toBe("-");
  });
});

describe("the line an agent reads while its command waits", () => {
  test("is one short line that says where the job stands in its lane", () => {
    const place = { place: 1, of: 3, lane: "large", cost: 4 } as const;
    const say = (reason: WaitReason) =>
      waitLine({ ...place, station: { kind: "refused", reason } });
    expect(say({ why: "short of memory" })).toBe(
      "waiting, place 1 of 3 in the large jobs, needs about 4.0GB, the machine is short of memory: large jobs run one at a time",
    );
    expect(say({ why: "out of memory" })).toContain(
      ", the machine is out of memory: a job starts only when none runs",
    );
    expect(say({ why: "alone", big: "itself" })).toContain(
      ", this job needs more than its lane holds: it waits for the lane to be empty",
    );
    expect(say({ why: "alone", big: "another" })).toContain(
      ", a job in this lane needs more than it holds: this one waits for it to end",
    );
    expect(say({ why: "at once", jobs: 3 })).toContain(", 3 jobs already run at once in this lane");
    expect(say({ why: "memory", gb: 2 })).toContain(", this lane lacks 2.0GB for this job");
  });

  test("a job behind a larger one is not told that it needs more than its lane holds", () => {
    const station = {
      kind: "behind",
      place: 1,
      ahead: { why: "alone", big: "itself" },
    } as const;
    const line = waitLine({ place: 2, of: 2, lane: "large", cost: 4, station });
    expect(line).toBe(
      "waiting, place 2 of 2 in the large jobs, needs about 4.0GB, behind place 1, which cannot start yet: that job needs more than the lane holds and waits for it to be empty",
    );
  });
});
