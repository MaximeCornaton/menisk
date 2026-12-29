import { expect, test } from "bun:test";
import { type Advice, adviceOf, type Silence, type Untold } from "../../src/domain/advice.ts";
import { NormalLine } from "../../src/domain/command-line.ts";
import { ANY_COMMAND } from "../../src/domain/default-rules.ts";
import type { Estimate } from "../../src/domain/estimate.ts";
import type { Refusal } from "../../src/domain/person-rules.ts";
import type { Lane } from "../../src/domain/queue.ts";
import type { Rule } from "../../src/domain/rule.ts";

const RULE: Rule = { class: "a", why: "b", match: /c/, cost: 4, timeout: 30, cached: false };
const REFUSED: Rule = { ...RULE, refused: "unless-allowed" };
const DEFAULT: Estimate = { cost: 4, from: "default" };
const MEASURED: Estimate = { cost: 4, from: "measured" };
const ALIKE: Estimate = { cost: 4, from: "alike" };
const THEIRS: Refusal = { pattern: "npm test", source: "settings.json" };
const CALLER = "/tools/heavy.sh";

interface Case {
  command?: string;
  rule?: Rule;
  estimate?: Estimate;
  lane?: Lane;
  ruled?: boolean;
  inside?: boolean;
}

/** An advice as data: the reason of an untold one asked. */
type Read = Exclude<Advice, { kind: "untold" }> | Untold;

const read = (advice: Advice): Read => (advice.kind === "untold" ? advice.why() : advice);

function advised({ command = "npm test", ruled, inside = false, ...known }: Case) {
  let asked = 0;
  const advice = adviceOf({
    line: NormalLine.of(command.split(" ")),
    own: [],
    caller: CALLER,
    rule: RULE,
    estimate: DEFAULT,
    lane: "large",
    ...known,
    ruledBy: () => (ruled ? THEIRS : undefined),
    inside: () => {
      asked++;
      return inside;
    },
  });
  return { advice: read(advice), askedIfInside: asked > 0 };
}

const QUEUE: Read = { kind: "queue", cost: 4 };
const NO: Read = { kind: "refused", rule: REFUSED };
const LEFT: Read = { kind: "left-to-rule", ruledBy: THEIRS };
const silent = (silence: Silence): Read => ({ kind: "silent", silence });

test.each<[string, Case, Read, boolean]>([
  ["a large job", {}, QUEUE, true],
  ["one measured small", { estimate: MEASURED, lane: "small" }, silent("small"), false],
  ["a small one that is refused", { rule: REFUSED, lane: "small" }, NO, true],
  ["one through a shell", { command: "sh -c x", rule: REFUSED }, silent("unread"), false],
  [
    "one of a program the hook does not know",
    { command: "docker build ." },
    silent("unread"),
    false,
  ],
  [
    "one no rule describes, never measured",
    { command: "npm x", rule: ANY_COMMAND },
    silent("unmeasured"),
    false,
  ],
  [
    "one no rule describes, measured large",
    { command: "npm x", rule: ANY_COMMAND, estimate: MEASURED },
    QUEUE,
    true,
  ],
  [
    "one no rule describes, large like its kind",
    { command: "npm x", rule: ANY_COMMAND, estimate: ALIKE },
    QUEUE,
    true,
  ],
  [
    "one no rule describes, small like its kind",
    { command: "npm x", rule: ANY_COMMAND, estimate: { ...ALIKE, cost: 0.1 }, lane: "small" },
    silent("small"),
    false,
  ],
  [
    "one already behind the caller, refused or not",
    { command: `${CALLER} npm test`, rule: REFUSED },
    silent("behind"),
    false,
  ],
  ["a large one a rule of the person may speak of", { ruled: true }, LEFT, false],
  ["a small one a rule of the person may speak of", { ruled: true, lane: "small" }, LEFT, false],
  ["a refused one a rule of the person may speak of", { ruled: true, rule: REFUSED }, NO, true],
  ["a large one inside a job", { inside: true }, silent("inside"), true],
  ["a refused one inside a job", { inside: true, rule: REFUSED }, silent("inside"), true],
  [
    "a refused one inside a job that a rule of the person may speak of",
    { inside: true, rule: REFUSED, ruled: true },
    silent("inside"),
    true,
  ],
])("%s", (_, given, advice, askedIfInside) => {
  expect(advised(given)).toEqual({ advice, askedIfInside });
});

test.each<[string, Rule, Advice]>([
  ["written plain", RULE, { kind: "write-plain", ruledBy: THEIRS }],
  ["refused first by a rule of Menisk", REFUSED, NO],
])("a queued form that may go around a rule of the person is %s", (_, rule, advice) => {
  expect(adviceOf({ around: THEIRS, rule })).toEqual(advice);
});
