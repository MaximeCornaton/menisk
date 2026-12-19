import type { QueueStatus } from "../../src/app/queue-status.ts";
import type { SessionView } from "../../src/app/session-view.ts";
import type { TokenReport } from "../../src/app/token-report.ts";
import { explainDoc } from "../../src/cli/explain.ts";
import { helpDoc } from "../../src/cli/help.ts";
import { historyDoc } from "../../src/cli/history.ts";
import { statusDoc } from "../../src/cli/status.ts";
import { threadsDoc } from "../../src/cli/status-threads.ts";
import { b, type Doc, v } from "../../src/cli/terminal/blocks.ts";
import { tokensDoc } from "../../src/cli/tokens.ts";
import { summarize } from "../../src/domain/history.ts";
import type { Rule } from "../../src/domain/rule.ts";

export const job = (pid: number, session: number, line: string, folder: string) => ({
  pid,
  session,
  class: "type-check",
  line,
  folder,
  priority: false,
  waited: 252_000,
  estimate: 4,
});

export const busy: QueueStatus = {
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
export const names = new Map([[48213, "payment refactor"]]);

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

const NOW = 1_800_000_000_000;
const MINUTE_MS = 60_000;
const ended = (klass: string, outcome: "passed" | "failed", ran: number, ago: number) => ({
  class: klass,
  outcome,
  ran,
  at: NOW - ago,
});
const queued = (pid: number, session: number, klass: string, waited: number) => ({
  ...job(pid, session, `bun run ${klass}`, "/Users/ana/DEV/shop"),
  class: klass,
  waited,
  estimate: klass === "type-check" ? 4 : 1.5,
});
const running = (pid: number, session: number, klass: string, ran: number, used: number) => ({
  ...queued(pid, session, klass, 0),
  ran,
  used,
  lane: "large" as const,
  place: 0,
});
const wait = (pid: number, session: number, klass: string, waited: number, place: number) => ({
  ...queued(pid, session, klass, waited),
  lane: "large" as const,
  place,
});

/** One reading of a busy machine, with invented sessions: what the live screen draws. */
export const screen = {
  now: NOW,
  view: {
    hardware: { memory: 16, cores: 10 },
    status: {
      capacity: busy.capacity,
      pressure: "normal" as const,
      lanes: [
        { lane: "small" as const, running: [], waiting: [] },
        {
          lane: "large" as const,
          running: [
            { ...queued(1, 10, "type-check", 0), ran: 26_000, used: 4.5 },
            { ...queued(2, 10, "tests", 0), ran: 1_000, used: 3 },
            { ...queued(3, 20, "lint", 0), ran: 58_000, used: 2 },
          ],
          waiting: [
            queued(4, 20, "type-check", 30_000),
            queued(5, 20, "tests", 20_000),
            queued(6, 20, "tests", 10_000),
          ],
        },
      ],
    },
    reasons: new Map([[4, { why: "memory" as const, gb: 2.5 }]]),
  },
  sessions: [
    {
      pid: 10,
      name: "shop",
      state: { is: "working", since: NOW - 5 * MINUTE_MS },
      running: [running(1, 10, "type-check", 26_000, 4.5), running(2, 10, "tests", 1_000, 3)],
      waiting: [wait(7, 10, "build", 8_000, 3)],
      recent: [
        ended("tests", "passed", 14_000, MINUTE_MS),
        ended("bun test", "failed", 1_000, 2 * MINUTE_MS),
        ended("tests", "passed", 20_000, 3 * MINUTE_MS),
        ended("tests", "passed", 21_000, 4 * MINUTE_MS),
      ],
    },
    {
      pid: 20,
      name: "mobile",
      state: undefined,
      running: [running(3, 20, "lint", 58_000, 2)],
      waiting: [
        wait(4, 20, "type-check", 30_000, 1),
        wait(5, 20, "tests", 20_000, 2),
        wait(6, 20, "tests", 10_000, 3),
      ],
      recent: [ended("type-check", "failed", 10_000, 5 * MINUTE_MS)],
    },
    {
      pid: 30,
      name: "blog",
      state: { is: "waits", since: NOW - 4 * MINUTE_MS },
      running: [],
      waiting: [],
      recent: [ended("check", "passed", 221_000, 6 * MINUTE_MS)],
    },
  ] satisfies SessionView[],
};

/** Every Doc the commands build, from fixed data: what they say, whoever shows it. */
export const DOCS: Record<string, Doc> = {
  "status, busy": statusDoc(busy, names),
  "status, idle": statusDoc(
    {
      ...busy,
      pressure: "normal",
      lanes: busy.lanes.map((l) => ({ ...l, running: [], waiting: [] })),
    },
    names,
  ),
  "status, live": threadsDoc(screen),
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
  help: helpDoc("1.0.0"),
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
