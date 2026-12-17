import { expect, test } from "bun:test";
import { ANY_COMMAND } from "../../src/domain/default-rules.ts";
import type { Estimate } from "../../src/domain/estimate.ts";
import { needsQueue } from "../../src/domain/needs-queue.ts";
import type { Rule } from "../../src/domain/rule.ts";

const RULE: Rule = { class: "a", why: "b", match: /c/, cost: 4, timeout: 30, cached: false };
const cost = (value: number, from: Estimate["from"] = "default"): Estimate => ({
  cost: value,
  from,
});

test.each([
  ["a large job", RULE, cost(4), true],
  ["one measured small", RULE, cost(1.5, "measured"), false],
  ["a small one that is refused", { ...RULE, refused: "unless-allowed" }, cost(1), true],
  ["one no rule describes, never measured", ANY_COMMAND, cost(ANY_COMMAND.cost), false],
  ["one no rule describes, measured large", ANY_COMMAND, cost(4, "measured"), true],
] as const)("%s", (_, rule, estimate, expected) => {
  expect(needsQueue(rule, estimate)).toBe(expected);
});
