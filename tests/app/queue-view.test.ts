import { expect, test } from "bun:test";
import { tmpdir } from "node:os";
import { queueJudge } from "../../src/app/line-judge.ts";
import { lineOf } from "../../src/app/line-of.ts";
import type { NormalLine } from "../../src/domain/command-line.ts";
import type { Past } from "../../src/domain/estimate.ts";
import { capacityOf, type Limits } from "../../src/domain/machine.ts";
import type { Rule } from "../../src/domain/rule.ts";
import { FAKE_DIGEST } from "../support.ts";

const NOTHING: Past = { own: [], behind: [], alike: [] };
const MACHINE = capacityOf({ memory: 16, cores: 10 }, "balanced");

const viewOf = (
  line: NormalLine,
  folder: string,
  rules: readonly Rule[],
  pastOf: (task: string) => Past,
  limits: Limits = MACHINE,
) => queueJudge(rules, { pastOf, limits, digest: FAKE_DIGEST }).viewed({ line, folder });

test("a command outside of a repository is explained with the whole path as its folder", async () => {
  const { location } = await viewOf(
    lineOf(["bun", "test", "a.test.ts"]),
    tmpdir(),
    [],
    () => NOTHING,
  );
  expect(location).toEqual({ repository: undefined, folder: tmpdir() });
});

test.each([
  [0.5, "small"],
  [0.4, "large"],
] as const)("where a small job needs at most %d GB, a job of 0.5 GB is %s", async (each, lane) => {
  const capacity = {
    ...MACHINE,
    small: { memory: 3, jobs: 2, each },
  };
  const explained = await viewOf(
    lineOf(["bun", "test", "a.test.ts"]),
    "/",
    [],
    () => NOTHING,
    capacity,
  );
  expect([explained.estimate.cost, explained.lane]).toEqual([0.5, lane]);
});

const LIGHT = {
  own: [],
  behind: [],
  alike: [0.1, 0.1, 0.1].map((peak) => ({ peak, showsNeed: true })),
};
const SAYS_BIG = { class: "big", why: "w", match: /^big/, cost: 4, timeout: 30, cached: false };

test("a command no rule describes takes the memory of commands like it, and its lane", async () => {
  const explained = await viewOf(lineOf(["tool", "a.txt"]), "/", [], () => LIGHT);
  expect([explained.estimate, explained.lane]).toEqual([{ cost: 0.1, from: "alike" }, "small"]);
});

test("a command a rule describes keeps the price of its rule", async () => {
  const explained = await viewOf(lineOf(["big", "a.txt"]), "/", [SAYS_BIG], () => LIGHT);
  expect([explained.estimate, explained.lane]).toEqual([{ cost: 4, from: "default" }, "large"]);
});

test.each([
  [/^env -i big/, ["env", "-i", "big", "a.txt"]],
  [/^timeout [0-9]+ big/, ["timeout", "60", "big", "a.txt"]],
])("the command behind never lowers %p, a rule that speaks of the wrapper", async (match, line) => {
  const light = [0.4, 0.4, 0.4].map((peak) => ({ peak, showsNeed: true }));
  const explained = await viewOf(lineOf(line), "/", [{ ...SAYS_BIG, match, cost: 9 }], () => ({
    own: [],
    behind: light,
    alike: [],
  }));
  expect([explained.estimate, explained.lane]).toEqual([{ cost: 9, from: "default" }, "large"]);
});

// The hidden line names a command and decides nothing of it.
test("a rule reads the line as written, and the past is asked by the hidden task", async () => {
  const asked: string[] = [];
  const explained = await viewOf(
    lineOf(["big", "--token", "fake-deploy"]),
    "/",
    [{ ...SAYS_BIG, match: /^big --token fake-deploy$/ }],
    (task) => {
      asked.push(task);
      return NOTHING;
    },
  );
  expect(explained.rule.class).toBe("big");
  expect(asked.join()).not.toContain("fake-deploy");
});
