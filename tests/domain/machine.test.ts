import { describe, expect, test } from "bun:test";
import { ruleFor } from "../../src/domain/classify.ts";
import { DEFAULT_RULES } from "../../src/domain/default-rules.ts";
import { capacityOf, LIGHT } from "../../src/domain/machine.ts";
import { laneOf, serve } from "../../src/domain/queue.ts";

/** Memory, cores; then GB for large jobs, how many, GB for small ones, GB of one at most, threads, workers. */
const MACS = [
  [8, 2, 5, 2, 1.5, 0.75, 1, 1],
  [8, 4, 5, 2, 1.5, 0.75, 2, 1],
  [16, 6, 10, 3, 3, 1.5, 2, 1],
  [8, 8, 5, 3, 1.5, 0.75, 3, 2],
  [16, 8, 10, 3, 3, 1.5, 3, 2],
  [16, 10, 10, 3, 3, 1.5, 3, 2],
  [24, 12, 15, 4, 4.5, 1.5, 3, 2],
  [36, 14, 22.5, 4, 6.75, 1.5, 4, 3],
  [64, 16, 40, 4, 12, 1.5, 4, 3],
  [128, 16, 80, 4, 24, 1.5, 4, 3],
  [512, 32, 320, 5, 96, 1.5, 6, 5],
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

  test("runs at least two small jobs at once, and at most one for each core", () => {
    expect(small.each * 2).toBeLessThanOrEqual(small.memory);
    expect(small.jobs).toBe(Math.max(2, cores));
  });

  test("has its cores filled about once", () => {
    const busy = (large.jobs * threads) / cores;
    expect(busy).toBeGreaterThanOrEqual(0.9);
    expect(busy).toBeLessThanOrEqual(1.15);
  });
});

test("the smallest machine has one large place and counts two small ones", () => {
  const { large, small, threads, workers } = capacityOf({ memory: 4, cores: 1 });
  expect([large.jobs, small.jobs, threads, workers]).toEqual([1, 2, 1, 1]);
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
  const { cost } = ruleFor(line.split(" "), [], where);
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

test("on the smallest machine, one large job and one light job at a time", () => {
  const capacity = capacityOf({ memory: 4, cores: 1 });
  const small = (id: number) => ({
    id,
    cost: LIGHT,
    lane: laneOf(LIGHT, capacity),
    session: id,
    priority: false,
    queuedAt: id,
    servedAt: null,
  });
  const large = { ...small(9), cost: 4, lane: laneOf(4, capacity) };
  const machine = { capacity, pressure: "normal" } as const;
  expect(capacity.large.jobs).toBe(1);
  // Two light jobs weigh more than the lane has: the second waits for the first.
  expect(serve([small(1), small(2), large], [], machine).starting.map((job) => job.id)).toEqual([
    1, 9,
  ]);
});

test("the capacity of a machine tells the memory it has, whole: the one fact the guard against a runaway reads", () => {
  expect(capacityOf({ memory: 24, cores: 8 }).memory).toBe(24);
});
