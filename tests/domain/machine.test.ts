import { describe, expect, test } from "bun:test";
import { ruleFor } from "../../src/domain/classify.ts";
import { NormalLine } from "../../src/domain/command-line.ts";
import { DEFAULT_RULES } from "../../src/domain/default-rules.ts";
import {
  capacityOf,
  LIGHT,
  limitsOf,
  QUEUE_FROM_AT_MOST,
  SHARE_BOOKED,
  SHARE_BOOKED_WHEN_SHORT,
  worthQueuing,
} from "../../src/domain/machine.ts";
import { MODES } from "../../src/domain/mode.ts";
import { roomOf, serve } from "../../src/domain/queue.ts";
import { machineAt, SIXTEEN } from "./machines.ts";

/** Memory, cores; then how many jobs at once, GB from which a job is queued, workers. */
const MACS = [
  [4, 1, 2, 0.5, 1],
  [8, 2, 2, 0.75, 1],
  [8, 4, 4, 0.75, 1],
  [8, 8, 8, 0.75, 2],
  [16, 6, 6, 1.5, 1],
  [16, 10, 10, 1.5, 2],
  [24, 12, 12, 1.5, 2],
  [36, 14, 14, 1.5, 3],
  [64, 16, 16, 1.5, 3],
  [512, 32, 32, 1.5, 5],
] as const;

test.each(MACS)("a Mac of %d GB and %d cores", (memory, cores, jobs, queueFrom, workers) => {
  expect(limitsOf({ memory, cores })).toEqual({ jobs, queueFrom, workers });
});

test.each(MODES)("in %s a Mac books its share of its memory, never more than it has", (mode) => {
  expect(SHARE_BOOKED[mode]).toBeLessThanOrEqual(1);
  for (const [memory, cores] of MACS) {
    expect(capacityOf({ memory, cores }, mode)).toEqual({
      ...limitsOf({ memory, cores }),
      memory: memory * SHARE_BOOKED[mode],
    });
  }
});

test("full books more than balanced, and the room under warning is under both", () => {
  expect(SHARE_BOOKED.full).toBeGreaterThan(SHARE_BOOKED.balanced);
  expect(SHARE_BOOKED_WHEN_SHORT).toBeLessThan(SHARE_BOOKED.balanced);
});

// `status --json` prints it as it is.
test("a capacity has one memory figure, written first", () => {
  expect(Object.keys(capacityOf(SIXTEEN, "balanced"))).toEqual([
    "memory",
    "jobs",
    "queueFrom",
    "workers",
  ]);
});

test.each([
  ["pnpm ls", false],
  ["tsc --version", false],
  ["npx biome check a.ts", false],
  ["bun test a.test.ts", false],
  ["npx vitest run a.test.ts", false],
  ["npx eslint a.ts", true],
  ["tsc --noEmit", true],
] as const)("on the smallest Mac sold, `%s` is worth queuing: %s", (line, queued) => {
  const where = {
    repository: undefined,
    folder: "",
    place: { isFolder: () => false, repositoryHas: () => false },
  };
  const {
    rule: { cost },
  } = ruleFor(NormalLine.of(line.split(" ")), [], where);
  expect(worthQueuing(cost, limitsOf({ memory: 8, cores: 8 }))).toBe(queued);
});

describe("the lightest commands", () => {
  const light = DEFAULT_RULES.filter(({ cost }) => cost === LIGHT);
  test("are the cheapest of the default rules", () => {
    expect(Math.min(...DEFAULT_RULES.map(({ cost }) => cost))).toBe(LIGHT);
  });

  test("are the rules that cost the lightest memory", () => {
    expect([...new Set(light.map(({ class: name }) => name))]).toEqual([
      "menisk",
      "question",
      "tests of named files",
      "bun test",
      "biome",
    ]);
  });

  test("are worth queuing on no machine, and a job above the most is on every one", () => {
    for (let memory = 1; memory <= 512; memory += 0.125) {
      const limits = limitsOf({ memory, cores: 4 });
      expect(worthQueuing(LIGHT, limits)).toBe(false);
      expect(worthQueuing(QUEUE_FROM_AT_MOST + 0.1, limits)).toBe(true);
      expect(worthQueuing(limits.queueFrom, limits)).toBe(false);
    }
  });
});

describe.each(MODES)("the guard under pressure comes after the mode, in %s", (mode) => {
  const capacity = capacityOf(SIXTEEN, mode);
  /** Two of these together are above the room of a machine short of memory. */
  const cost = roomOf(machineAt(SIXTEEN, "warning")) * 0.75;
  const job = (id: number) => ({
    id,
    cost,
    session: id,
    priority: false,
    servedAt: id,
    refusedFor: null,
  });

  test.each([
    ["warning", [], [1]],
    ["warning", [{ ...job(9), ran: 0 }], []],
    ["critical", [], [1]],
    ["critical", [{ ...job(9), ran: 0 }], []],
  ] as const)("under %s pressure beside %j", (pressure, running, starting) => {
    const service = serve([job(1), job(2)], [...running], {
      hardware: SIXTEEN,
      capacity,
      pressure,
    });
    expect(service.starting.map(({ id }) => id)).toEqual([...starting]);
  });
});
