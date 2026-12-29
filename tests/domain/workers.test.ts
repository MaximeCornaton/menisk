import { describe, expect, test } from "bun:test";
import { NormalLine } from "../../src/domain/command-line.ts";
import { capacityOf } from "../../src/domain/machine.ts";
import { limitedCommand, limitedEnvironment } from "../../src/domain/workers.ts";

const CAPACITY = { ...capacityOf({ memory: 16, cores: 10 }, "balanced"), workers: 4 };

describe("limitedEnvironment", () => {
  test("limits what the caller left open, keeps what the caller said", () => {
    const env = limitedEnvironment(
      { HOME: "/home", VITEST_MAX_FORKS: "6", VITEST_MAX_THREADS: "" },
      CAPACITY,
    );
    expect(env).toMatchObject({
      HOME: "/home",
      VITEST_MAX_FORKS: "6",
      VITEST_MIN_FORKS: "1",
      VITEST_MAX_THREADS: "4",
    });
  });

  // They share the memory of their program: a limit on them only makes it longer.
  test("limits the threads of no program", () => {
    const env = limitedEnvironment({}, CAPACITY);
    expect(Object.keys(env).filter((name) => !name.startsWith("VITEST_"))).toEqual([]);
  });
});

describe("limitedCommand", () => {
  test.each([
    "jest a.test.ts",
    "npx jest",
    "npx jest@29 a",
    "pnpm exec jest a",
    "node_modules/.bin/jest a",
  ])("the workers of the machine for %s", (line) => {
    expect(limitedCommand(NormalLine.of(line.split(" ")), CAPACITY)).toEqual([
      ...line.split(" "),
      "--maxWorkers=4",
    ]);
  });

  test.each(["npx jest --runInBand", "npx jest -i", "npx jest -w 4", "npx jest --maxWorkers=4"])(
    "the caller already said: %s",
    (line) => {
      expect(limitedCommand(NormalLine.of(line.split(" ")), CAPACITY)).toEqual(line.split(" "));
    },
  );

  // The option goes where the command's own arguments end in the line as written, never where a wrapper would read it.
  test.each([
    ["nice npx jest a", "nice npx jest a --maxWorkers=4"],
    ["timeout 600 npx jest", "timeout 600 npx jest --maxWorkers=4"],
    ["xargs npx jest", "xargs npx jest --maxWorkers=4"],
    ["find . -exec npx jest {} +", "find . -exec npx jest --maxWorkers=4 {} +"],
    ["find . -exec npx jest a ;", "find . -exec npx jest a --maxWorkers=4 ;"],
    ["parallel -j 1 npx jest ::: a b", "parallel -j 1 npx jest --maxWorkers=4 ::: a b"],
    [
      "parallel -j1 timeout 5 npx jest ::: a",
      "parallel -j1 timeout 5 npx jest --maxWorkers=4 ::: a",
    ],
    ["nice env A=1 xargs npx jest", "nice env A=1 xargs npx jest --maxWorkers=4"],
    ["env A=1 npx jest --ci", "env A=1 npx jest --ci --maxWorkers=4"],
  ])("a wrapper does not read the option: %s", (line, limited) => {
    expect(limitedCommand(NormalLine.of(line.split(" ")), CAPACITY).join(" ")).toBe(limited);
  });

  test("a command inside one word has no place for the option, and runs as it is", () => {
    const raw = ["env", "-S", "npx jest"];
    expect(limitedCommand(NormalLine.of(raw), CAPACITY)).toEqual(raw);
  });

  test("a wrapper does not hide that the caller already said", () => {
    const raw = "nice npx jest --runInBand".split(" ");
    expect(limitedCommand(NormalLine.of(raw), CAPACITY)).toEqual(raw);
  });

  test.each(["npm run jest -- a", "yarn jest a", "pnpm jest a", "bun run jest", "node --run jest"])(
    "nothing for what may be a script named jest: %s",
    (line) => {
      expect(limitedCommand(NormalLine.of(line.split(" ")), CAPACITY)).toEqual(line.split(" "));
    },
  );

  test("nothing for another command", () => {
    expect(limitedCommand(NormalLine.of(["npx", "vitest", "run"]), CAPACITY)).toEqual([
      "npx",
      "vitest",
      "run",
    ]);
  });
});
