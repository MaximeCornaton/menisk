import { expect, test } from "bun:test";
import { explainCommand } from "../../src/app/explain-command.ts";
import { capacityOf } from "../../src/domain/machine.ts";

test.each([
  [0.5, "small"],
  [0.4, "large"],
] as const)("where a small job needs at most %d GB, a job of 0.5 GB is %s", async (each, lane) => {
  const capacity = {
    ...capacityOf({ memory: 16, cores: 10 }),
    small: { memory: 3, jobs: 2, each },
  };
  const explained = await explainCommand(["bun", "test", "a.test.ts"], "/", [], () => [], capacity);
  expect([explained.estimate.cost, explained.lane]).toEqual([0.5, lane]);
});

test.each([
  [0.2, 0.2, "small"],
  [0.1, 4, "large"],
] as const)(
  "a command that passed once at 0.2 GB, where a small job needs at most %d GB, costs %d GB: %s",
  async (each, cost, lane) => {
    const capacity = {
      ...capacityOf({ memory: 16, cores: 10 }),
      small: { memory: 3, jobs: 2, each },
    };
    const runs = () => [{ peak: 0.2, passed: true }];
    const explained = await explainCommand(["some", "program"], "/", [], runs, capacity);
    expect([explained.estimate.cost, explained.lane]).toEqual([cost, lane]);
  },
);
