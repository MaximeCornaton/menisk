import { expect, test } from "bun:test";
import { NormalLine } from "../../src/domain/command-line.ts";
import { ANY_COMMAND } from "../../src/domain/default-rules.ts";
import type { Estimate } from "../../src/domain/estimate.ts";
import { silenceOf } from "../../src/domain/needs-queue.ts";
import type { Rule } from "../../src/domain/rule.ts";

const RULE: Rule = { class: "a", why: "b", match: /c/, cost: 4, timeout: 30, cached: false };
const REFUSED: Rule = { ...RULE, refused: "unless-allowed" };
const DEFAULT: Estimate = { cost: 4, from: "default" };
const MEASURED: Estimate = { cost: 4, from: "measured" };
const ALIKE: Estimate = { cost: 4, from: "alike" };

test.each([
  ["a large job", "npm test", RULE, DEFAULT, "large", undefined],
  ["one measured small", "npm test", RULE, MEASURED, "small", "small"],
  ["a small one that is refused", "npm test", REFUSED, DEFAULT, "small", undefined],
  ["one through a shell", "sh -c x", REFUSED, DEFAULT, "large", "unread"],
  ["one of a program the hook does not know", "docker build .", RULE, DEFAULT, "large", "unread"],
  ["one no rule describes, never measured", "npm x", ANY_COMMAND, DEFAULT, "large", "unmeasured"],
  ["one no rule describes, measured large", "npm x", ANY_COMMAND, MEASURED, "large", undefined],
  ["one no rule describes, large like its kind", "npm x", ANY_COMMAND, ALIKE, "large", undefined],
  [
    "one no rule describes, small like its kind",
    "npm x",
    ANY_COMMAND,
    { ...ALIKE, cost: 0.1 },
    "small",
    "small",
  ],
  ["a large one a rule of the person may speak of", "npm test", RULE, DEFAULT, "large", "ruled"],
] as const)("%s", (_, command, rule, estimate, lane, expected) => {
  const line = NormalLine.of(command.split(" "));
  const ruled = () => expected === "ruled";
  expect(silenceOf({ line, own: [], rule, estimate, lane, ruled })).toBe(expected);
});
