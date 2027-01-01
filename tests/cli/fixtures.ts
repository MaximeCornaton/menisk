import type { SessionFacts } from "../../src/adapters/agents/agent.ts";
import { type QueueStatus, viewOf } from "../../src/app/queue-status.ts";
import { groupBySession } from "../../src/app/session-view.ts";
import type { TokenReport } from "../../src/app/token-report.ts";
import { explainDoc } from "../../src/cli/explain.ts";
import { helpDoc } from "../../src/cli/help.ts";
import { historyDoc } from "../../src/cli/history.ts";
import { statusDoc } from "../../src/cli/status.ts";
import { type ScreenData, threadsDoc } from "../../src/cli/status-threads.ts";
import { b, type Doc, v } from "../../src/cli/terminal/blocks.ts";
import { tokensDoc } from "../../src/cli/tokens.ts";
import type { Reading } from "../../src/domain/awake.ts";
import { summarize } from "../../src/domain/history.ts";
import { capacityOf } from "../../src/domain/machine.ts";
import { type Machine, roomOf } from "../../src/domain/queue.ts";
import type { Rule } from "../../src/domain/rule.ts";
import type { FinishedStep } from "../../src/domain/stored-queue.ts";
import { MINUTE } from "../../src/domain/units.ts";
import { placed, spanOf } from "../support.ts";

/** A span the awake clock measured: the calendar saw a sleep more, so a number taken from the calendar shows. */
const awakeSpan = (ms: number) => spanOf(ms + SLEEP, ms);
const SLEEP = 10_000_000;

export const job = (pid: number, session: number, line: string, folder: string) => ({
  pid,
  session,
  class: "type-check",
  line,
  folder,
  priority: false,
  queuedAt: 0,
  waited: 252_000,
  estimate: 4,
});

export const names = new Map([[48213, "payment refactor"]]);

const BUSY_HARDWARE = { memory: 16, cores: 4 };
const BUSY_MACHINE: Machine = {
  hardware: BUSY_HARDWARE,
  capacity: capacityOf(BUSY_HARDWARE, "balanced"),
  pressure: "warning",
};

export const busy: QueueStatus = {
  capacity: BUSY_MACHINE.capacity,
  pressure: BUSY_MACHINE.pressure,
  room: roomOf(BUSY_MACHINE),
  running: [
    {
      ...job(100, 48213, "bunx tsc --noEmit -p tsconfig.build.json", "/Users/ana/DEV/shop"),
      startedAt: 0,
      ran: 725_000,
      used: 3.7,
      usedComplete: true,
    },
  ],
  waiting: placed([
    job(
      101,
      51907,
      "bun test tests/checkout/refund-flow.test.ts tests/checkout",
      "/Users/ana/DEV/api",
    ),
    { ...job(102, 77, "pnpm build", "/Users/ana/OTHER/shop"), priority: true },
  ]),
};

/** The printed page of `status`, on the machine of `busy` unless another is given. */
export const printed = (status: QueueStatus, named = names, hardware = BUSY_HARDWARE) =>
  statusDoc({ hardware, status }, named);

const rule: Rule = {
  class: "type-check",
  why: "a type-check loads a whole program in memory",
  match: /tsc/,
  cost: 4,
  timeout: 30,
  cached: true,
};

const finished = (klass: string, outcome: "passed" | "kept", ran: number) => ({
  class: klass,
  outcome,
  waited: awakeSpan(3_000),
  ran: awakeSpan(ran),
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
  pricedAs: {},
  rebuiltEstimated: { expired: false, changed: false },
  unpriced: 0,
  unpricedModels: [],
});
const report: TokenReport = {
  total: usage(1200, 48),
  groups: [
    { key: "a1b2c3d4e5", label: "payment refactor", usage: usage(800, 31) },
    { key: "f6e5d4c3b2", label: "f6e5d4c3b2", usage: usage(400, 17) },
  ],
  oneHourCache: [
    { type: "builder", kind: "subagent", paid: 31, saving: 4.2, estimated: true },
    { type: "main session", kind: "session", paid: 17, saving: 2.5, estimated: false },
  ],
};

const NOW = { wall: 1_800_000_000_000, awake: 90_000_000, local: 5_000 } satisfies Reading;
const ended = (klass: string, outcome: "passed" | "failed", ran: number, ago: number) => ({
  class: klass,
  outcome,
  ran: awakeSpan(ran),
  at: NOW.wall - ago,
});

/** The machine of the screen, and what it may take: the capacity is the one the program computes for it. */
const HARDWARE = { memory: 16, cores: 10 };
const MACHINE: Machine = {
  hardware: HARDWARE,
  capacity: capacityOf(HARDWARE, "balanced"),
  pressure: "normal",
};

let nextId = 0;
const stored = (pid: number, session: number, klass: string, cost: number, folder: string) => ({
  id: ++nextId,
  pid,
  born: "Mon Jan 1 00:00:00 2027",
  session,
  class: klass,
  task: `bun run ${klass}`,
  commandId: klass,
  line: `bun run ${klass}`,
  folder,
  content: null,
  priority: false,
  defaultCost: cost,
  weight: cost,
  timeout: 30,
  queuedAt: NOW.wall,
  queuedAwake: NOW.awake,
  cost,
});
const runs = (klass: string, session: number, pid: number, cost: number, ran: number) => ({
  ...stored(pid, session, klass, cost, "/Users/ana/DEV/shop"),
  startedAt: NOW.wall - ran,
  startedAwake: NOW.awake - ran,
  ran,
  command: null,
  container: null,
});
const waits = (klass: string, session: number, pid: number, cost: number, waited: number) => ({
  ...stored(pid, session, klass, cost, "/Users/ana/DEV/shop"),
  queuedAt: NOW.wall - waited,
  queuedAwake: NOW.awake - waited,
  startedAt: null,
  startedAwake: null,
  command: null,
  container: null,
  servedAt: NOW.wall - waited,
  refusedFor: null,
});

/**
 * One reading of a busy machine, with invented sessions, made by the same functions that read a real one: what
 * the live screen draws. The jobs that run hold 12.5 of the 13.6 GB that may be booked, so the first job that waits
 * says what the queue lacks for it.
 */
const reading = (() => {
  const running = [
    runs("type-check", 10, 1, 4, 26_000),
    runs("tests", 10, 2, 2, 1_000),
    runs("build", 20, 3, 6, 58_000),
    runs("lint", 10, 8, 0.5, 9_000),
  ];
  const waiting = [
    waits("type-check", 20, 4, 4, 30_000),
    waits("tests", 20, 5, 2, 20_000),
    waits("tests", 20, 6, 2, 10_000),
    waits("deploy", 10, 7, 3, 8_000),
  ];
  const held = new Map([
    [1, 4.5],
    [2, 1.8],
    [3, 2.5],
    [8, 0.3],
  ]);
  const view = viewOf({ waiting, running, now: NOW }, MACHINE, (job) => {
    const used = held.get(job.pid) ?? null;
    return { used, usedComplete: used !== null };
  });
  return {
    ...view,
    now: NOW,
    running: view.status.running.map((job) => ({ ...job, counted: true, stranded: null })),
    finished: new Map<number, FinishedStep[]>([
      [
        10,
        [
          ended("tests", "passed", 14_000, MINUTE),
          ended("bun test", "failed", 1_000, 2 * MINUTE),
          ended("tests", "passed", 20_000, 3 * MINUTE),
          ended("tests", "passed", 21_000, 4 * MINUTE),
        ],
      ],
      [20, [ended("type-check", "failed", 10_000, 5 * MINUTE)]],
      [30, [ended("check", "passed", 221_000, 6 * MINUTE)]],
    ]),
  };
})();

/** The screen: what Claude Code would say of its sessions, and the reading grouped by session. */
export const screen: ScreenData = {
  view: reading,
  sessions: groupBySession(
    reading,
    new Map<number, SessionFacts>([
      [10, { pid: 10, name: "shop", state: { is: "working", since: NOW.wall - 5 * MINUTE } }],
      [20, { pid: 20, name: "mobile" }],
      [30, { pid: 30, name: "blog", state: { is: "waits", since: NOW.wall - 4 * MINUTE } }],
    ]),
  ),
};

/** The status of a busy machine, which tests read apart from the others. */
export const BUSY_STATUS = printed(busy);

/** Every Doc the commands build, from fixed data: what they say, whoever shows it. */
export const DOCS: Record<string, Doc> = {
  "status, busy": BUSY_STATUS,
  "status, idle": printed({ ...busy, pressure: "normal", running: [], waiting: [] }),
  "status, live": threadsDoc(screen),
  history: historyDoc(
    summarize([
      finished("type-check", "passed", 90_000),
      finished("lint", "passed", 4_000),
      finished("lint", "kept", 4_000),
    ]),
    1,
  ),
  explain: explainDoc(
    "bunx tsc --noEmit",
    {
      rule,
      location: { repository: "/work/app/.git", folder: "" },
      estimate: { cost: 4, from: "default" },
      limits: capacityOf(HARDWARE, "balanced"),
      keepsPass: true,
      advice: { kind: "queue", cost: 4 },
    },
    { caller: "menisk run --", folders: ["/work/app"], ownRules: true },
  ),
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
    b.table(
      [{ head: "COLUMN", key: "column", of: "text", means: "A legend, for people only." }],
      [[v.text("a cell")]],
    ),
    b.legend(),
  ],
};
