import { expect, test } from "bun:test";
import { tmpdir } from "node:os";
import { explainCommand } from "../../src/app/explain-command.ts";
import { capacityOf } from "../../src/domain/machine.ts";

test("a command outside of a repository is explained with the whole path as its folder", async () => {
  const { location } = await explainCommand(
    ["bun", "test", "a.test.ts"],
    tmpdir(),
    [],
    () => [],
    capacityOf({ memory: 16, cores: 10 }),
  );
  expect(location).toEqual({ repository: undefined, folder: tmpdir() });
});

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
