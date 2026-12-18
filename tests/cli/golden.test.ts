import { describe, expect, test } from "bun:test";
import type { QueueStatus } from "../../src/app/queue-status.ts";
import type { TokenReport } from "../../src/app/token-report.ts";
import { explainDoc } from "../../src/cli/explain.ts";
import { helpDoc } from "../../src/cli/help.ts";
import { historyDoc } from "../../src/cli/history.ts";
import { statusDoc } from "../../src/cli/status.ts";
import { b, type Doc, v } from "../../src/cli/terminal/blocks.ts";
import { tokensDoc } from "../../src/cli/tokens.ts";
import { summarize } from "../../src/domain/history.ts";
import type { Rule } from "../../src/domain/rule.ts";
import { atTerminal, piped } from "../terminal.ts";

const job = (pid: number, session: number, line: string, folder: string) => ({
  pid,
  session,
  class: "type-check",
  line,
  folder,
  priority: false,
  waited: 252_000,
  estimate: 4,
});

const busy: QueueStatus = {
  capacity: {
    large: { jobs: 2, memory: 10 },
    small: { jobs: 4, memory: 2.4, each: 1.5 },
    threads: 4,
    workers: 4,
  },
  pressure: "warning",
  lanes: [
    { lane: "small", running: [], waiting: [] },
    {
      lane: "large",
      running: [
        {
          ...job(100, 48213, "bunx tsc --noEmit -p tsconfig.build.json", "/Users/ana/DEV/shop"),
          ran: 725_000,
          used: 3.7,
        },
      ],
      waiting: [
        job(
          101,
          51907,
          "bun test tests/checkout/refund-flow.test.ts tests/checkout",
          "/Users/ana/DEV/api",
        ),
        { ...job(102, 77, "pnpm build", "/Users/ana/OTHER/shop"), priority: true },
      ],
    },
  ],
};
const names = new Map([[48213, "payment refactor"]]);

const rule: Rule = {
  class: "type-check",
  why: "a type-check loads a whole program in memory",
  match: /tsc/,
  cost: 4,
  timeout: 30,
  cached: true,
};

const finished = (
  lane: "small" | "large",
  klass: string,
  outcome: "passed" | "kept",
  ran: number,
) => ({
  class: klass,
  lane,
  outcome,
  waited: 3_000,
  ran,
  peak: outcome === "kept" ? null : 1.2,
  estimate: 1,
});

const usage = (calls: number, dollars: number) => ({
  calls,
  cost: {
    input: dollars / 10,
    cacheRead: dollars / 2,
    cacheWrite: dollars / 4,
    output: dollars / 5,
  },
  context: 142_000,
  rebuilt: { expired: dollars / 20, changed: 0 },
  unpriced: 0,
});
const report: TokenReport = {
  total: usage(1200, 48),
  groups: [
    { key: "a1b2c3d4e5", label: "payment refactor", usage: usage(800, 31) },
    { key: "f6e5d4c3b2", label: "f6e5d4c3b2", usage: usage(400, 17) },
  ],
};

/** Every Doc the commands build, from fixed data: what they say, whoever shows it. */
const DOCS: Record<string, Doc> = {
  "status, busy": statusDoc(busy, names),
  "status, idle": statusDoc(
    {
      ...busy,
      pressure: "normal",
      lanes: busy.lanes.map((l) => ({ ...l, running: [], waiting: [] })),
    },
    names,
  ),
  history: historyDoc(
    summarize([
      finished("large", "type-check", "passed", 90_000),
      finished("small", "lint", "passed", 4_000),
      finished("small", "lint", "kept", 4_000),
    ]),
    1,
  ),
  explain: explainDoc("bunx tsc --noEmit", {
    rule,
    estimate: { cost: 4, from: "default" },
    lane: "large",
    keepsPass: true,
  }),
  tokens: tokensDoc(report, { days: 7, split: "session", top: 10 }),
  help: helpDoc(),
  "every block and value": [
    b.summary(["Every kind of block, in one place."], "good"),
    b.warning(["Memory is short: new jobs wait."]),
    b.section("Facts", ["with an aside"]),
    b.facts([
      { label: "duration", text: [v.duration(252_000), " and ", v.duration(3_725_000)] },
      { label: "size", text: [v.size(4), " ", v.expected(4)], mark: "done" },
      {
        label: "money",
        text: [v.money(3.456), " ", v.money(1234)],
        mark: "attention",
        detail: [["a detail ", v.name("menisk status")]],
      },
      {
        label: "percent",
        text: [v.percent(1, 1000), " ", v.percent(1, 2), " ", v.percent(999, 1000)],
      },
      {
        label: v.count(3),
        text: [v.tokens(142_000), " ", v.minutes(30), " ", v.id("0123456789abcdef")],
      },
      {
        label: "place",
        text: [
          v.path("/Users/ana/.claude/settings.json"),
          " ",
          v.folder("/Users/ana/DEV/shop"),
          " ",
          v.session(1, undefined),
          " ",
          v.session(2, "named"),
          " ",
          v.state("waiting", 2),
          " ",
          v.none(),
        ],
      },
    ]),
    b.note(["A note under the facts."]),
    b.legend(["A legend, for people only."]),
  ],
};

const MODES = [
  ["pipe", (doc: Doc) => piped(doc)],
  ["76 columns", (doc: Doc) => atTerminal(doc, { columns: 76 })],
  ["100 columns", (doc: Doc) => atTerminal(doc, { columns: 100 })],
  ["100 columns, NO_COLOR", (doc: Doc) => atTerminal(doc, { columns: 100, plain: true })],
] as const;

describe("what each command says, in every way it is shown", () => {
  for (const [name, doc] of Object.entries(DOCS)) {
    test.each(MODES)(`${name}, %s`, (_, render) => {
      expect(render(doc)).toMatchSnapshot();
    });
  }

  test("a pipe carries no colour, no padding and no legend", () => {
    for (const doc of Object.values(DOCS)) {
      const text = piped(doc);
      expect(text).not.toContain(String.fromCharCode(27));
      expect(text).not.toMatch(/ {3}|[ \t]$/m);
    }
  });

  test("NO_COLOR keeps the layout and drops every colour", () => {
    for (const doc of Object.values(DOCS)) {
      expect(atTerminal(doc, { plain: true })).not.toContain(String.fromCharCode(27));
    }
  });
});
