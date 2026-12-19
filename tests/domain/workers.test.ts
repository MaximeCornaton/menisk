import { describe, expect, test } from "bun:test";
import { capacityOf } from "../../src/domain/machine.ts";
import { limitedCommand, limitedEnvironment } from "../../src/domain/workers.ts";

const CAPACITY = { ...capacityOf({ memory: 16, cores: 10 }), threads: 5, workers: 4 };

describe("limitedEnvironment", () => {
  test("limits what the caller left open, keeps what the caller said", () => {
    const env = limitedEnvironment(
      { HOME: "/home", VITEST_MAX_FORKS: "6", GOMAXPROCS: "" },
      CAPACITY,
    );
    expect(env).toMatchObject({
      HOME: "/home",
      VITEST_MAX_FORKS: "6",
      VITEST_MIN_FORKS: "1",
      GOMAXPROCS: "5",
      RAYON_NUM_THREADS: "5",
      VITEST_MAX_THREADS: "4",
    });
  });
});

describe("limitedCommand", () => {
  test.each([
    "jest a.test.ts",
    "npx jest",
    "pnpm exec jest a",
    "node_modules/.bin/jest a",
    "node node_modules/.bin/jest a",
    "node node_modules/jest/bin/jest a",
    "/usr/bin/time ./node_modules/.bin/jest a",
    "env CI=1 node --inspect node_modules/jest/bin/jest",
    "time -p npx jest",
  ])("the workers of the machine for %s", (line) => {
    expect(limitedCommand(line.split(" "), CAPACITY)).toEqual([
      ...line.split(" "),
      "--maxWorkers=4",
    ]);
  });

  test.each(["npx jest --runInBand", "npx jest -i", "npx jest -w 4", "npx jest --maxWorkers=4"])(
    "the caller already said: %s",
    (line) => {
      expect(limitedCommand(line.split(" "), CAPACITY)).toEqual(line.split(" "));
    },
  );

  test.each([
    "cat node_modules/.bin/jest",
    "git add src/jest",
    "time ls jest",
    "node build.js jest",
  ])("nothing for a command that only names jest: %s", (line) => {
    expect(limitedCommand(line.split(" "), CAPACITY)).toEqual(line.split(" "));
  });

  test("nothing for another command", () => {
    expect(limitedCommand(["npx", "vitest", "run"], CAPACITY)).toEqual(["npx", "vitest", "run"]);
  });
});
