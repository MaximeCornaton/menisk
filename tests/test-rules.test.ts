import { expect, test } from "bun:test";
import { FINE, type Fixtures, FLAGGED, flaggedBy, namedAs } from "./support.ts";

// The rule on how the tests are written (biome/no-own-limit.grit), read by Biome over tests/ (biome.json).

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
