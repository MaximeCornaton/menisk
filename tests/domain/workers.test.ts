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
  // jest.js is how node runs jest (node node_modules/jest/bin/jest.js): wanted on every system, one rule.
  test.each([
    "jest a.test.ts",
    "npx jest",
    "pnpm exec jest a",
    "node_modules/.bin/jest a",
    "node_modules/.bin/jest.cmd a",
    "C:\\app\\node_modules\\.bin\\jest.exe a",
    "node node_modules/jest/bin/jest.js a",
    "node --inspect node_modules/jest/bin/jest.js a",
    "node.exe C:\\app\\node_modules\\jest\\bin\\jest.js a",
    "bun node_modules/jest/bin/jest.js a",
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
    "pnpm exec jester a",
    "./jester a",
    "node_modules/.bin/jest.cmdx a",
    "ls jest.js.map",
  ])("nothing for a program whose name only begins like jest: %s", (line) => {
    expect(limitedCommand(line.split(" "), CAPACITY)).toEqual(line.split(" "));
  });

  // An argument that names a file called jest.js is no reason to take the program for jest.
  test.each([
    "echo config/jest.js",
    "eslint config/jest.js",
    "tsc config/jest.js",
    "prettier --check ./jest.js",
    "cat node_modules/jest/bin/jest.js",
    "node scripts/build.js jest.js",
    "git diff jest.cmd",
    "echo jest",
  ])("nothing when jest is only an argument: %s", (line) => {
    expect(limitedCommand(line.split(" "), CAPACITY)).toEqual(line.split(" "));
  });

  test("nothing for another command", () => {
    expect(limitedCommand(["npx", "vitest", "run"], CAPACITY)).toEqual(["npx", "vitest", "run"]);
  });
});
