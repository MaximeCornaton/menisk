import { expect, test } from "bun:test";
import { explainCommand } from "../../src/app/explain-command.ts";
import { capacityOf } from "../../src/domain/machine.ts";

test.each([
  [0.5, "small"],
  [0.4, "large"],
] as const)(
  "where a small job needs at most %d GB, a job of 0.5 GB is %s",
  async (memory, lane) => {
    const capacity = { ...capacityOf({ memory: 16, cores: 10 }), small: { memory, jobs: 2 } };
    const explained = await explainCommand(
      ["bun", "test", "a.test.ts"],
      "/",
      [],
      () => [],
      capacity,
    );
    expect([explained.estimate.cost, explained.lane]).toEqual([0.5, lane]);
  },
);
