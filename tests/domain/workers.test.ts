import { describe, expect, test } from "bun:test";
import { ruleFor } from "../../src/domain/classify.ts";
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

const limited = (line: string) =>
  limitedCommand(NormalLine.of(line.split(" ")), CAPACITY).join(" ");

describe("limitedCommand", () => {
  test.each([
    "jest a.test.ts",
    "npx jest",
    "npx jest@29 a",
    "pnpm exec jest a",
    "node_modules/.bin/jest a",
    "bunx jest",
    "bunx --bun jest",
    "bun x jest",
    "npx --yes jest",
    "npx -y jest",
    "npx -p jest jest",
    "npx -- jest a",
    "pnpm dlx jest",
    "pnpm exec jest@29",
    "pnpm --filter app exec jest",
    "pnpm -w exec jest",
    "pnpm -c exec jest",
    "yarn dlx jest",
    "yarn exec jest",
    "yarn workspace app exec jest",
    "corepack pnpm exec jest",
    "node node_modules/jest/bin/jest.js",
    "node ./node_modules/.bin/jest a",
    "node -r ts-node/register node_modules/jest/bin/jest.js",
    "npx node node_modules/.bin/jest",
    "node --require=ts-node/register node_modules/.bin/jest",
    "node --conditions dev node_modules/.bin/jest",
    "node -C dev node_modules/.bin/jest",
    // A path into a package is a file, not a script of the project.
    "bun node_modules/.bin/jest",
    "bun --bun node_modules/.bin/jest",
    "npx --prefix app jest",
    "npx -C app jest",
  ])("the workers of the machine for %s", (line) => {
    expect(limited(line)).toBe(`${line} --maxWorkers=4`);
    // The rules read the same program.
    const nowhere = { isFolder: () => false, repositoryHas: () => false };
    const where = { repository: undefined, folder: "/", place: nowhere };
    expect(ruleFor(NormalLine.of(line.split(" ")), [], where).rule.class).toStartWith("tests");
  });

  // npm reads the options that follow the program it starts, up to `--`: what jest is given stands past it.
  test.each([
    ["npm exec jest", "npm exec jest -- --maxWorkers=4"],
    ["npm x jest a", "npm x jest a -- --maxWorkers=4"],
    ["npm -w app exec jest", "npm -w app exec jest -- --maxWorkers=4"],
    ["corepack npm exec jest", "corepack npm exec jest -- --maxWorkers=4"],
    ["npm exec -- jest a", "npm exec -- jest a --maxWorkers=4"],
    ["npm exec jest -- a", "npm exec jest -- a --maxWorkers=4"],
    ["npm exec -- jest -- a", "npm exec -- jest --maxWorkers=4 -- a"],
  ])("past the `--` that npm keeps for itself: %s", (line, expected) => {
    expect(limited(line)).toBe(expected);
  });

  // After its own `--`, jest takes every word for the name of a test file.
  test.each([
    ["jest -- a.test.ts", "jest --maxWorkers=4 -- a.test.ts"],
    ["npx jest --ci -- a", "npx jest --ci --maxWorkers=4 -- a"],
    ["xargs npx jest --", "xargs npx jest --maxWorkers=4 --"],
    ["find . -exec npx jest -- {} +", "find . -exec npx jest --maxWorkers=4 -- {} +"],
  ])("before the `--` of jest: %s", (line, expected) => {
    expect(limited(line)).toBe(expected);
  });

  test.each([
    "eslint packages/jest",
    "pytest tests/jest",
    "tsc -p packages/jest",
    "npx eslint node_modules/.bin/jest",
    "pnpm --dir packages/jest exec eslint .",
    "npm --prefix packages/jest exec eslint",
    "npx --cache /tmp/jest eslint .",
    "yarn --cwd packages/jest exec eslint",
    "bun --cwd packages/jest x eslint",
    "npm -w jest exec eslint",
    "node scripts/jest",
    "node node_modules/jest/bin/other.js",
    "node build.js node_modules/.bin/jest",
    // A question to node is node's.
    "node -h node_modules/.bin/jest",
    // npm refuses a `--call` that is given arguments too.
    "npx -c jest",
    "npm exec --call jest",
    "npx -c node_modules/.bin/jest",
    // `bun exec` hands a line to the shell of bun.
    "bun exec jest",
    // A script may have a `/` in its name.
    "bun ci/jest",
    "npx --prefix packages/jest eslint .",
    "npx -C packages/jest eslint .",
  ])("nothing for a line whose program is not jest: %s", (line) => {
    expect(limited(line)).toBe(line);
  });

  test("an option of the runner is not one of jest's", () => {
    expect(limited("npm -w app exec -- jest")).toBe("npm -w app exec -- jest --maxWorkers=4");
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

  test.each([
    ...["npm run jest -- a", "yarn jest a", "pnpm jest a", "bun run jest", "node --run jest"],
    ...["yarn workspace app jest", "npm -w app run jest", "bun jest", "yarn run exec jest"],
    ...["yarn node node_modules/.bin/jest", "npx yarn jest"],
  ])("nothing for what may be a script named jest: %s", (line) => {
    expect(limitedCommand(NormalLine.of(line.split(" ")), CAPACITY)).toEqual(line.split(" "));
  });

  test("nothing for another command", () => {
    expect(limitedCommand(NormalLine.of(["npx", "vitest", "run"]), CAPACITY)).toEqual([
      "npx",
      "vitest",
      "run",
    ]);
  });
});
