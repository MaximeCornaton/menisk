import { describe, expect, test } from "bun:test";
import { limitedCommand, limitedEnvironment } from "../../src/domain/workers.ts";

describe("limitedEnvironment", () => {
  test("limits what the caller left open, keeps what the caller said", () => {
    const env = limitedEnvironment({ HOME: "/home", VITEST_MAX_FORKS: "6", GOMAXPROCS: "" });
    expect(env).toMatchObject({
      HOME: "/home",
      VITEST_MAX_FORKS: "6",
      VITEST_MIN_FORKS: "1",
      GOMAXPROCS: "3",
      RAYON_NUM_THREADS: "3",
    });
  });
});

describe("limitedCommand", () => {
  test.each(["jest a.test.ts", "npx jest", "pnpm exec jest a", "node_modules/.bin/jest a"])(
    "two workers for %s",
    (line) => {
      expect(limitedCommand(line.split(" "))).toEqual([...line.split(" "), "--maxWorkers=2"]);
    },
  );

  test.each(["npx jest --runInBand", "npx jest -i", "npx jest -w 4", "npx jest --maxWorkers=4"])(
    "the caller already said: %s",
    (line) => {
      expect(limitedCommand(line.split(" "))).toEqual(line.split(" "));
    },
  );

  test("nothing for another command", () => {
    expect(limitedCommand(["npx", "vitest", "run"])).toEqual(["npx", "vitest", "run"]);
  });
});
