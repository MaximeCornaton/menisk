import { expect, test } from "bun:test";
import { FINE, type Fixtures, FLAGGED, flaggedBy, namedAs } from "./support.ts";

// The rules on how the tests are written (biome/no-own-limit.grit, biome/no-own-start.grit, biome/no-own-terminal.grit,
// biome/no-raced-limit.grit, biome/no-timed-limit.grit), read by Biome over tests/ (biome.json).

const LIMIT_FIXTURES: Fixtures = {
  "tests/number.ts": [FLAGGED, 'test("x", () => {\n  run();\n}, 20_000);'],
  "tests/one-line.ts": [FLAGGED, 'test("x", () => run(), 20_000);'],
  "tests/product.ts": [FLAGGED, 'test("x", () => run(), 20 * SECOND);'],
  "tests/lower-case-name.ts": [FLAGGED, 'test("x", async () => {\n  await run();\n}, limit);'],
  "tests/named-body.ts": [FLAGGED, 'test("x", body, 20_000);'],
  "tests/options-last.ts": [FLAGGED, 'test("x", () => run(), { timeout: 20_000 });'],
  "tests/options-first.ts": [FLAGGED, 'test("x", { timeout: 20_000 }, () => run());'],
  "tests/it.ts": [FLAGGED, 'it("x", () => run(), 20_000);'],
  "tests/group.ts": [FLAGGED, 'describe("x", { timeout: 20_000 }, () => {});'],
  "tests/if.ts": [FLAGGED, 'test.if(ready)("x", () => run(), 20_000);'],
  "tests/skip-if.ts": [FLAGGED, 'test.skipIf(MAC)("x", () => {\n  run();\n}, 20_000);'],
  "tests/each.ts": [FLAGGED, 'test.each([\n  1,\n  2,\n])("x %d", (n) => run(n), 20_000);'],
  "tests/hook.ts": [FLAGGED, "beforeAll(() => run(), 20_000);"],
  "tests/hook-after.ts": [FLAGGED, "afterEach(async () => {\n  await run();\n}, 20_000);"],
  "tests/whole-file.ts": [FLAGGED, "setDefaultTimeout(20_000);"],
  "tests/whole-file-jest.ts": [FLAGGED, "jest.setTimeout(20_000);"],
  "tests/plain.ts": [FINE, 'test("x", () => {\n  run();\n});'],
  "tests/plain-each.ts": [FINE, 'test.each([1, 2])("x %d", (n) => run(n));'],
  "tests/plain-hook.ts": [FINE, "beforeAll(() => run());"],
  "tests/timer.ts": [FINE, "setTimeout(() => {\n  run();\n}, 500);"],
  "tests/interval.ts": [FINE, "setInterval(() => run(), 500);"],
  "tests/other-call.ts": [FINE, "until(() => run(), { of: 1 }, 500);"],
  "tests/regex-test.ts": [FINE, "export const a = /x/.test(text);"],
  "tests/word.ts": [FINE, '// setDefaultTimeout(5)\nexport const a = "setDefaultTimeout(5)";'],
  "src/elsewhere.ts": [FINE, "setDefaultTimeout(20_000);"],
};

test("no test, group or hook has a limit of time of its own", () => {
  expect(flaggedBy("no-own-limit.grit", LIMIT_FIXTURES)).toEqual(namedAs(LIMIT_FIXTURES, FLAGGED));
});

const START_FIXTURES: Fixtures = {
  "tests/runtime.ts": [FLAGGED, 'start([process.execPath, MAIN, "run"]);'],
  "tests/bare.ts": [FLAGGED, 'start(["bun", MAIN]);'],
  "tests/some-flags.ts": [FLAGGED, 'start([process.execPath, "--no-env-file", MAIN]);'],
  "tests/loaded.ts": [FLAGGED, 'start([process.execPath, "--preload", files[0], MAIN]);'],
  "tests/on-lines.ts": [FLAGGED, "start([\n  process.execPath,\n  ...flags,\n  MAIN,\n]);"],
  "tests/by-the-factory.ts": [FINE, 'start([...fromSources(LOADED), "run"]);'],
  "tests/by-its-shebang.ts": [FINE, 'start([MAIN, "run", "--", "bun", "--eval", "1"]);'],
  "tests/other-program.ts": [FINE, 'start([process.execPath, "-e", script]);'],
  "tests/variables.ts": [FINE, "shell({ bun: process.execPath, MAIN });"],
  "src/elsewhere.ts": [FINE, "start([process.execPath, MAIN]);"],
};

test("no test starts the sources of Menisk by hand: one factory gives the runtime its flags", () => {
  expect(flaggedBy("no-own-start.grit", START_FIXTURES)).toEqual(namedAs(START_FIXTURES, FLAGGED));
});

const TERMINAL_FIXTURES: Fixtures = {
  "tests/options.ts": [FLAGGED, 'Bun.spawn(["ls"], { env, terminal: { cols: 80, rows: 24 } });'],
  "tests/shorthand.ts": [FLAGGED, 'Bun.spawn(["ls"], { terminal });'],
  "tests/one-object.ts": [FLAGGED, 'Bun.spawn({ cmd: ["ls"], terminal: opened });'],
  "tests/made-apart.ts": [FLAGGED, "export const opened = new Bun.Terminal({ cols: 80 });"],
  "tests/imported.ts": [FLAGGED, 'import { spawn } from "bun";\nspawn(["ls"]);'],
  "tests/imported-class.ts": [
    FLAGGED,
    'import { file, Terminal } from "bun";\nfile(new Terminal({}).name);',
  ],
  "tests/taken-out.ts": [FLAGGED, "const { Terminal } = Bun;\nnew Terminal({});"],
  "tests/imported-other.ts": [FINE, 'import { file } from "bun";\nfile("spawn");'],
  "tests/spawn-of-node.ts": [FINE, 'import { spawn } from "node:child_process";\nspawn("ls");'],
  "tests/no-terminal.ts": [FINE, 'Bun.spawn(["ls"], { stdout: "pipe" });'],
  "tests/other-object.ts": [FINE, "export const asked = { terminal: 1 };"],
};

test("no test opens a terminal by Bun: one tool makes them all", () => {
  expect(flaggedBy("no-own-terminal.grit", TERMINAL_FIXTURES)).toEqual(
    namedAs(TERMINAL_FIXTURES, FLAGGED),
  );
});

const RACED_FIXTURES: Fixtures = {
  "tests/waits.ts": [
    FLAGGED,
    'test("x", async () => {\n  start("--timeout", "0.05");\n  await until(() => machine.logged().length === 2);\n});',
  ],
  "tests/waits-in-a-block.ts": [
    FLAGGED,
    'test.skipIf(MAC)("x", async () => {\n  start("--timeout", "1");\n  await until(() => {\n    return m.logged()[0];\n  });\n});',
  ],
  "tests/value-after-equals.ts": [
    FLAGGED,
    'test("x", async () => {\n  start("--timeout=0.05");\n  await until(() => machine.logged()[0]);\n});',
  ],
  "tests/within.ts": [
    FLAGGED,
    'test("x", async () => {\n  start("--timeout", "1");\n  await within(() => machine.logged()[0], 100);\n});',
  ],
  "tests/reading-passed.ts": [
    FLAGGED,
    'test("x", async () => {\n  start("--timeout", "1");\n  await until(machine.logged);\n});',
  ],
  "tests/words-of-a-refusal.ts": [
    FINE,
    'test("x", async () => {\n  expect(said).toContain("--timeout takes a number");\n  await until(() => machine.logged()[0]);\n});',
  ],
  "tests/reads-after.ts": [
    FINE,
    'test("x", async () => {\n  await run("--timeout", "0.5");\n  expect(machine.logged()).toEqual([]);\n});',
  ],
  "tests/no-limit.ts": [
    FINE,
    'test("x", async () => {\n  await until(() => machine.logged()[0]);\n});',
  ],
  "tests/other-wait.ts": [
    FINE,
    'test("x", async () => {\n  start("--timeout", "1");\n  await until(() => ended());\n});',
  ],
};

test("no test waits for what a command logs while a time limit of its own runs on that command", () => {
  expect(flaggedBy("no-raced-limit.grit", RACED_FIXTURES)).toEqual(
    namedAs(RACED_FIXTURES, FLAGGED),
  );
});

const TIMED_FIXTURES: Fixtures = {
  "tests/elapsed.ts": [FLAGGED, "expect(Date.now() - started).toBeLessThan(4_000);"],
  "tests/elapsed-at-most.ts": [
    FLAGGED,
    "expect(performance.now() - began).toBeLessThanOrEqual(25);",
  ],
  "tests/clock.ts": [FLAGGED, "expect(clock.now().local - began).toBeLessThan(POLL);"],
  "tests/each-round.ts": [FLAGGED, "expect((performance.now() - began) / rounds).toBeLessThan(1);"],
  "tests/refused-opposite.ts": [FLAGGED, "expect(Date.now() - started).not.toBeGreaterThan(10);"],
  "tests/on-the-right.ts": [FLAGGED, "expect(4_000).toBeGreaterThan(Date.now() - started);"],
  "tests/on-the-right-at-least.ts": [
    FLAGGED,
    "expect(POLL).toBeGreaterThanOrEqual(clock.now().local - began);",
  ],
  "tests/not-less.ts": [FINE, "expect(Date.now() - started).not.toBeLessThan(150);"],
  "tests/elapsed-on-the-left.ts": [FINE, "expect(Date.now() - started).toBeGreaterThan(150);"],
  "tests/processor.ts": [FLAGGED, "const before = process.cpuUsage();"],
  "tests/two-clocks.ts": [
    FINE,
    "expect(Math.abs(Date.now() / SECOND - uptime())).toBeLessThan(5);",
  ],
  "tests/at-least.ts": [FINE, "expect(Date.now() - started).toBeGreaterThanOrEqual(150);"],
  "tests/count.ts": [FINE, "expect(looks).toBeLessThan(MOST_LOOKS);"],
  "tests/ratio.ts": [FINE, "expect(costRatio(short, long, AT_MOST)).toBeLessThan(AT_MOST);"],
  "tests/cost.ts": [FINE, "const before = process.cpuUsage();"],
  "src/elsewhere.ts": [FINE, "const before = process.cpuUsage();"],
};

test("no test puts a limit on a time it measured, and one tool reads the processor", () => {
  expect(flaggedBy("no-timed-limit.grit", TIMED_FIXTURES)).toEqual(
    namedAs(TIMED_FIXTURES, FLAGGED),
  );
});
