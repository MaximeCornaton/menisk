import { describe, expect, test } from "bun:test";
import { ruleFor } from "../../src/domain/classify.ts";
import { DEFAULT_RULES } from "../../src/domain/default-rules.ts";
import { capacityOf, LIGHT } from "../../src/domain/machine.ts";
import { laneOf } from "../../src/domain/queue.ts";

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

test("the smallest machine still runs one large job, and two small ones", () => {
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
  const where = { isFolder: () => false, repositoryHas: () => false };
  const { cost } = ruleFor(line.split(" "), [], where);
  expect(laneOf(cost, capacityOf({ memory: 8, cores: 8 }))).toBe(lane);
});

describe("the lightest commands", () => {
  const light = DEFAULT_RULES.filter(({ cost }) => cost === LIGHT);

  test("are the rules that cost the lightest memory", () => {
    expect(light.map(({ class: name }) => name)).toEqual([
      "menisk",
      "question",
      "bun test",
      "tests of named files",
      "biome",
    ]);
  });

  test.each([2, 4, 5, 6, 8, 16])("are small jobs on a Mac of %d GB", (memory) => {
    for (const { class: name, cost } of light) {
      expect([name, laneOf(cost, capacityOf({ memory, cores: 4 }))]).toEqual([name, "small"]);
    }
  });

  test("are small jobs on every size of machine", () => {
    for (let memory = 1; memory <= 512; memory += 0.25) {
      for (const cores of [1, 2, 4, 8, 32]) {
        expect(laneOf(LIGHT, capacityOf({ memory, cores }))).toBe("small");
      }
    }
  });
});
