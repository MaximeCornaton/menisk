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
  const limited = (line: string) =>
    limitedCommand(NormalLine.of(line.split(" ")), CAPACITY).join(" ");

  /** The option is added where the line says `HERE`: first among those of jest. */
  const placed = (line: string) =>
    expect(limited(line.replace(" HERE", ""))).toBe(line.replace("HERE", "--maxWorkers=4"));

  // Every launcher, option and version that the one reader of the tools reads (`tool-reading.ts`).
  test.each([
    "jest HERE a.test.ts",
    "npx jest HERE",
    "pnpm exec jest HERE a",
    "node_modules/.bin/jest HERE a",
    "yarn jest HERE",
    "pnpm jest HERE",
    "bunx jest HERE",
    "npx jest@29 HERE",
    "yarn run jest HERE",
    "npx -p jest@29 jest HERE",
    "pnpm -w exec jest HERE",
    "node --experimental-vm-modules node_modules/.bin/jest HERE a",
  ])("however jest is started: %s", placed);

  // What stands behind the `--` of jest is a file for it. npm keeps what stands before its own.
  test.each([
    "npx jest HERE -- a.test.ts",
    "npm exec -- jest HERE",
    "npm exec -- jest HERE -- a",
    "npm run jest -- HERE a",
  ])("before the files that stand behind `--`: %s", placed);

  test.each([
    "nice npx jest HERE a",
    "timeout 600 npx jest HERE",
    "xargs npx jest HERE",
    "find . -exec npx jest HERE {} +",
    "find . -exec npx jest HERE a ;",
    "parallel -j 1 npx jest HERE ::: a b",
    "parallel -j1 timeout 5 npx jest HERE ::: a",
    "nice env A=1 xargs npx jest HERE",
    "env A=1 npx jest HERE --ci",
  ])("a wrapper does not read the option: %s", placed);

  // npm keeps an option for itself unless `--` stands before it; a file of that name is no runner.
  test.each([
    ["npm would keep it", "npm exec jest"],
    ["npm would keep it", "npm run jest a"],
    ["a file of that name", "cat tests/jest"],
    ["a file of that name", "npx vitest run tests/jest"],
    ["the caller already said", "npx jest --runInBand"],
    ["the caller already said", "npx jest -i"],
    ["the caller already said", "npx jest -w 4"],
    ["the caller already said", "npx jest --maxWorkers=4"],
    ["the caller already said, behind a wrapper", "nice npx jest --runInBand"],
    ["another runner", "npx vitest run"],
  ])("nothing is added when %s: %s", (_, line) => expect(limited(line)).toBe(line));

  test("a command inside one word has no place for the option, and runs as it is", () => {
    const raw = ["env", "-S", "npx jest"];
    expect(limitedCommand(NormalLine.of(raw), CAPACITY)).toEqual(raw);
  });
});
