import { describe, expect, test } from "bun:test";
import { ruleFor } from "../../src/domain/classify.ts";
import { NormalLine } from "../../src/domain/command-line.ts";
import { DEFAULT_RULES } from "../../src/domain/default-rules.ts";
import { capacityOf, LIGHT } from "../../src/domain/machine.ts";
import { MODES } from "../../src/domain/mode.ts";
import { laneOf, serve } from "../../src/domain/queue.ts";

/** Memory, cores; then GB for large jobs, how many, GB for small ones, GB of one at most, workers. */
const MACS = [
  [8, 2, 5, 2, 1.5, 0.75, 1],
  [8, 4, 5, 2, 1.5, 0.75, 1],
  [16, 6, 10, 3, 3, 1.5, 1],
  [8, 8, 5, 4, 1.5, 0.75, 2],
  [16, 8, 10, 4, 3, 1.5, 2],
  [16, 10, 10, 5, 3, 1.5, 2],
  [24, 12, 15, 6, 4.5, 1.5, 2],
  [36, 14, 22.5, 7, 6.75, 1.5, 3],
  [64, 16, 40, 8, 12, 1.5, 3],
  [128, 16, 80, 8, 24, 1.5, 3],
  [512, 32, 320, 16, 96, 1.5, 5],
] as const;

describe.each(MACS)("a Mac of %d GB and %d cores", (memory, cores, ...expected) => {
  const { large, small, workers } = capacityOf({ memory, cores }, "balanced");

  test("takes what its size allows", () => {
    expect([large.memory, large.jobs, small.memory, small.each, workers]).toEqual([...expected]);
  });

  test("leaves the system half of what large jobs do not take", () => {
    expect(memory - large.memory - small.memory).toBe((memory - large.memory) / 2);
  });

  test("runs at least two small jobs at once, and at most one for each core", () => {
    expect(small.each * 2).toBeLessThanOrEqual(small.memory);
    expect(small.jobs).toBe(Math.max(2, cores));
  });
});

test("the smallest machine has one large place and counts two small ones", () => {
  const { large, small, workers } = capacityOf({ memory: 4, cores: 1 }, "balanced");
  expect([large.jobs, small.jobs, workers]).toEqual([1, 2, 1]);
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
  expect(laneOf(cost, capacityOf({ memory: 8, cores: 8 }, "balanced"))).toBe(lane);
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

  test.each([3, 4, 5, 6, 8, 16])("are small jobs on a machine of %d GB", (memory) => {
    for (const { class: name, cost } of light) {
      expect([name, laneOf(cost, capacityOf({ memory, cores: 4 }, "balanced"))]).toEqual([
        name,
        "small",
      ]);
    }
  });

  test.each([1, 2, 2.5])(
    "are large on a machine of %d GB, where the lane cannot hold one",
    (memory) => {
      expect(laneOf(LIGHT, capacityOf({ memory, cores: 4 }, "balanced"))).toBe("large");
    },
  );

  test("are small on every machine whose lane can hold one, and large on none other", () => {
    for (let memory = 1; memory <= 512; memory += 0.125) {
      for (const cores of [1, 2, 4, 8, 32]) {
        const capacity = capacityOf({ memory, cores }, "balanced");
        const holdsOne = capacity.small.memory >= LIGHT;
        expect([memory, laneOf(LIGHT, capacity)]).toEqual([memory, holdsOne ? "small" : "large"]);
      }
    }
  });
});

test.each(MODES)("in %s the lanes never promise more than the machine has, at any size", (mode) => {
  for (let memory = 1; memory <= 512; memory += 0.125) {
    for (let cores = 1; cores <= 128; cores++) {
      const { large, small } = capacityOf({ memory, cores }, mode);
      // A job alone in a lane may take more than the lane: it never takes more than `each`.
      const promised = large.memory + Math.max(small.memory, small.each);
      expect(promised <= memory).toBe(true);
    }
  }
});

// `status --json` prints it as it is: its text in `balanced` is that of the versions with no mode.
test("in balanced, a capacity is written as it was before there were modes", () => {
  expect(JSON.stringify(capacityOf({ memory: 16, cores: 10 }, "balanced"))).toBe(
    '{"large":{"memory":10,"jobs":5},"small":{"memory":3,"jobs":10,"each":1.5},"workers":2}',
  );
});

test("a mode changes nothing but the memory of the large jobs", () => {
  for (let memory = 1; memory <= 512; memory += 0.125) {
    for (const cores of [1, 2, 8, 32]) {
      const balanced = capacityOf({ memory, cores }, "balanced");
      const full = capacityOf({ memory, cores }, "full");
      const large = { ...balanced.large, memory: full.large.memory };
      expect(full).toEqual({ ...balanced, large });
    }
  }
});

test.each([
  [8, 6.5],
  [16, 13],
  [36, 29.25],
  [128, 104],
])("in full, the large jobs of a Mac of %d GB book what the small lane leaves", (memory, large) => {
  expect(capacityOf({ memory, cores: 8 }, "full").large.memory).toBe(large);
});

describe.each(MODES)("the guard under pressure comes after the mode, in %s", (mode) => {
  const capacity = capacityOf({ memory: 16, cores: 10 }, mode);
  const job = (id: number) => ({
    id,
    cost: 3,
    lane: laneOf(3, capacity),
    session: id,
    priority: false,
    servedAt: id,
    refusedFor: null,
  });

  test.each([
    ["warning", [], [1]],
    ["warning", [job(9)], []],
    ["critical", [], [1]],
    ["critical", [job(9)], []],
  ] as const)("under %s pressure beside %j", (pressure, running, starting) => {
    const service = serve([job(1), job(2)], [...running], { capacity, pressure });
    expect(service.starting.map(({ id }) => id)).toEqual([...starting]);
  });
});

test("on the smallest machine, one large job and one light job at a time", () => {
  const capacity = capacityOf({ memory: 4, cores: 1 }, "balanced");
  const small = (id: number) => ({
    id,
    cost: LIGHT,
    lane: laneOf(LIGHT, capacity),
    session: id,
    priority: false,
    servedAt: id,
    refusedFor: null,
  });
  const large = { ...small(9), cost: 4, lane: laneOf(4, capacity) };
  const machine = { capacity, pressure: "normal" } as const;
  expect(capacity.large.jobs).toBe(1);
  // Two light jobs weigh more than the lane has: the second waits for the first.
  expect(serve([small(1), small(2), large], [], machine).starting.map((job) => job.id)).toEqual([
    1, 9,
  ]);
});
