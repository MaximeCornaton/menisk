import { expect, test } from "bun:test";
import { ANY_COMMAND } from "../../src/domain/default-rules.ts";
import type { Estimate } from "../../src/domain/estimate.ts";
import { needsQueue } from "../../src/domain/needs-queue.ts";
import type { Rule } from "../../src/domain/rule.ts";

const RULE: Rule = { class: "a", why: "b", match: /c/, cost: 4, timeout: 30, cached: false };
const DEFAULT: Estimate = { cost: 4, from: "default" };
const MEASURED: Estimate = { cost: 4, from: "measured" };
const ALIKE: Estimate = { cost: 4, from: "alike" };

test.each([
  ["a large job", RULE, DEFAULT, "large", true],
  ["one measured small", RULE, MEASURED, "small", false],
  ["a small one that is refused", { ...RULE, refused: "unless-allowed" }, DEFAULT, "small", true],
  ["one no rule describes, never measured", ANY_COMMAND, DEFAULT, "large", false],
  ["one no rule describes, measured large", ANY_COMMAND, MEASURED, "large", true],
  ["one no rule describes, large like those like it", ANY_COMMAND, ALIKE, "large", true],
  [
    "one no rule describes, small like those like it",
    ANY_COMMAND,
    { ...ALIKE, cost: 0.1 },
    "small",
    false,
  ],
] as const)("%s", (_, rule, estimate, lane, expected) => {
  expect(needsQueue(rule, estimate, lane)).toBe(expected);
});
