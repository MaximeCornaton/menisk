import { describe, expect, test } from "bun:test";
import { ruleFor } from "../../src/domain/classify.ts";
import { capacityOf } from "../../src/domain/machine.ts";
import { laneOf } from "../../src/domain/queue.ts";

/** Memory, cores; then GB for large jobs, how many, GB of a small one, how many, threads, workers. */
const MACS = [
  [8, 2, 5, 2, 0.75, 2, 1, 1],
  [8, 4, 5, 2, 0.75, 2, 2, 1],
  [16, 6, 10, 3, 1.5, 2, 2, 1],
  [8, 8, 5, 3, 0.75, 2, 3, 2],
  [16, 8, 10, 3, 1.5, 2, 3, 2],
  [16, 10, 10, 3, 1.5, 2, 3, 2],
  [24, 12, 15, 4, 1.5, 2, 3, 2],
  [36, 14, 22.5, 4, 1.5, 2, 4, 3],
  [64, 16, 40, 4, 1.5, 3, 4, 3],
  [128, 16, 80, 4, 1.5, 3, 4, 3],
  [512, 32, 320, 5, 1.5, 6, 6, 5],
] as const;

describe.each(MACS)("a Mac of %d GB and %d cores", (memory, cores, ...expected) => {
  const { large, small, threads, workers } = capacityOf({ memory, cores });

  test("takes what its size allows", () => {
    expect([large.memory, large.jobs, small.memory, small.jobs, threads, workers]).toEqual([
      ...expected,
    ]);
  });

  test("leaves the system half of what large jobs do not take", () => {
    expect(small.jobs * small.memory).toBeLessThanOrEqual((memory - large.memory) / 2);
  });

  test("has its cores filled about once", () => {
    const busy = (large.jobs * threads) / cores;
    expect(busy).toBeGreaterThanOrEqual(0.9);
    expect(busy).toBeLessThanOrEqual(1.15);
  });
});

test("the smallest machine still runs one job", () => {
  const { large, threads, workers } = capacityOf({ memory: 4, cores: 1 });
  expect([large.jobs, threads, workers]).toEqual([1, 1, 1]);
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
