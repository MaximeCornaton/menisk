import { describe, expect, test } from "bun:test";
import { ruleFor } from "../../src/domain/classify.ts";
import { NormalLine } from "../../src/domain/command-line.ts";
import { DEFAULT_RULES } from "../../src/domain/default-rules.ts";
import {
  type Capacity,
  capacityOf,
  LIGHT,
  SMALL_COUNT_AT_LEAST,
} from "../../src/domain/machine.ts";
import { laneOf, serve } from "../../src/domain/queue.ts";

/** Memory, cores; then GB for large jobs, how many, GB for small ones, GB of one at most, threads, workers. */
const MACS = [
  [8, 2, 5, 2, 1.5, 0.75, 1, 1],
  [8, 4, 5, 2, 1.5, 0.75, 2, 1],
  [16, 6, 10, 3, 3, 1.5, 2, 1],
  [8, 8, 5, 4, 1.5, 0.75, 3, 2],
  [16, 8, 10, 4, 3, 1.5, 3, 2],
  [16, 10, 10, 5, 3, 1.5, 3, 2],
  [24, 12, 15, 6, 4.5, 1.5, 3, 2],
  [36, 14, 22.5, 7, 6.75, 1.5, 4, 3],
  [64, 16, 40, 8, 12, 1.5, 4, 3],
  [128, 16, 80, 8, 24, 1.5, 4, 3],
  [512, 32, 320, 16, 96, 1.5, 6, 5],
] as const;

describe.each(MACS)("a Mac of %d GB and %d cores", (memory, cores, ...expected) => {
  const { large, small, threads, workers } = capacityOf({ memory, cores });

  test("takes what its size allows", () => {
    expect([large.memory, large.jobs, small.memory, small.each, threads, workers]).toEqual([
      ...expected,
    ]);
  });

  test("leaves the system half of what large jobs do not take", () => {
    expect(memory - large.memory - small.memory).toBe((memory - large.memory) / 2);
  });

  test("holds two of the heaviest small jobs, and counts one for each core above the floor", () => {
    expect(small.each * 2).toBeLessThanOrEqual(small.memory);
    expect(small.jobs).toBe(Math.max(SMALL_COUNT_AT_LEAST, cores));
  });
});

/** Memory, cores; then how many small jobs, GB for them, GB of one at most, threads, workers. */
describe.each([
  [8, 1, 4, 1.5, 0.75, 1, 1],
  [8, 2, 4, 1.5, 0.75, 1, 1],
  [8, 3, 4, 1.5, 0.75, 2, 1],
  [8, 4, 4, 1.5, 0.75, 2, 1],
  [8, 10, 10, 1.5, 0.75, 3, 2],
  [16, 1, 4, 3, 1.5, 1, 1],
  [16, 2, 4, 3, 1.5, 1, 1],
  [16, 3, 4, 3, 1.5, 2, 1],
  [16, 4, 4, 3, 1.5, 2, 1],
  [16, 10, 10, 3, 1.5, 3, 2],
] as const)(
  "the floor of the count of small jobs at %d GB and %d cores",
  (memory, cores, ...expected) => {
    test("changes nothing else", () => {
      const { small, threads, workers } = capacityOf({ memory, cores });
      expect([small.jobs, small.memory, small.each, threads, workers]).toEqual([...expected]);
    });
  },
);

test("the smallest machine has one large place and counts as many small ones as the floor says", () => {
  const { large, small, threads, workers } = capacityOf({ memory: 4, cores: 1 });
  expect([large.jobs, small.jobs, threads, workers]).toEqual([1, 4, 1, 1]);
});

test.each([
  ["pnpm ls", "small"],
  ["tsc --version", "small"],
  ["npx biome check a.ts", "small"],
  ["bun test a.test.ts", "small"],
  ["npx vitest run a.test.ts", "small"],
  ["npx eslint a.ts", "large"],
  ["tsc --noEmit", "large"],
] as const)("on the smallest Mac sold, `%s` is a %s job", (line, lane) => {
  const where = {
    repository: undefined,
    folder: "",
    place: { isFolder: () => false, repositoryHas: () => false },
  };
  const {
    rule: { cost },
  } = ruleFor(NormalLine.of(line.split(" ")), [], where);
  expect(laneOf(cost, capacityOf({ memory: 8, cores: 8 }))).toBe(lane);
});

describe("the lightest commands", () => {
  const light = DEFAULT_RULES.filter(({ cost }) => cost === LIGHT);
  test("are the cheapest of the default rules", () => {
    expect(Math.min(...DEFAULT_RULES.map(({ cost }) => cost))).toBe(LIGHT);
  });

  test("are the rules that cost the lightest memory", () => {
    expect(light.map(({ class: name }) => name)).toEqual([
      "menisk",
      "question",
      "bun test",
      "tests of named files",
      "biome",
    ]);
  });

  test.each([3, 4, 5, 6, 8, 16])("are small jobs on a machine of %d GB", (memory) => {
    for (const { class: name, cost } of light) {
      expect([name, laneOf(cost, capacityOf({ memory, cores: 4 }))]).toEqual([name, "small"]);
    }
  });

  test.each([1, 2, 2.5])(
    "are large on a machine of %d GB, where the lane cannot hold one",
    (memory) => {
      expect(laneOf(LIGHT, capacityOf({ memory, cores: 4 }))).toBe("large");
    },
  );

  test("are small on every machine whose lane can hold one, and large on none other", () => {
    for (let memory = 1; memory <= 512; memory += 0.125) {
      for (const cores of [1, 2, 4, 8, 32]) {
        const capacity = capacityOf({ memory, cores });
        const holdsOne = capacity.small.memory >= LIGHT;
        expect([memory, laneOf(LIGHT, capacity)]).toEqual([memory, holdsOne ? "small" : "large"]);
      }
    }
  });
});

test("the lanes never promise more than the machine has, at any size and number of cores", () => {
  for (let memory = 1; memory <= 512; memory += 0.125) {
    for (let cores = 1; cores <= 128; cores++) {
      const { large, small } = capacityOf({ memory, cores });
      // A job alone in a lane may take more than the lane: it never takes more than `each`.
      const promised = large.memory + Math.max(small.memory, small.each);
      expect(promised <= memory).toBe(true);
    }
  }
});

const waitingJob = (id: number, cost: number, capacity: Capacity) => ({
  id,
  cost,
  lane: laneOf(cost, capacity),
  session: id,
  priority: false,
  queuedAt: id,
  servedAt: null,
  refusedFor: null,
});

test.each([
  [8, 0.5, [1, 2, 3]],
  [8, 0.75, [1, 2]],
  [16, 0.5, [1, 2, 3, 4]],
  [16, 1.5, [1, 2]],
] as const)(
  "on %d GB and 2 cores, small jobs of %d GB start as far as their weights fit the lane",
  (memory, cost, started) => {
    const capacity = capacityOf({ memory, cores: 2 });
    const waiting = [1, 2, 3, 4].map((id) => waitingJob(id, cost, capacity));
    const { starting } = serve(waiting, [], { capacity, pressure: "normal" });
    expect(starting.map((job) => job.id)).toEqual([...started]);
  },
);

test("on the smallest machine, one large job and one light job at a time", () => {
  const capacity = capacityOf({ memory: 4, cores: 1 });
  const small = (id: number) => waitingJob(id, LIGHT, capacity);
  const large = waitingJob(9, 4, capacity);
  const machine = { capacity, pressure: "normal" } as const;
  expect(capacity.large.jobs).toBe(1);
  // Two light jobs weigh more than the lane has: the second waits for the first.
  expect(serve([small(1), small(2), large], [], machine).starting.map((job) => job.id)).toEqual([
    1, 9,
  ]);
});
