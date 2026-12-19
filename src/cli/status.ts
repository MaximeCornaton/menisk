import { parseArgs } from "node:util";
import type { SessionFacts } from "../adapters/agents/agent.ts";
import { openSessions } from "../adapters/agents/index.ts";
import { NoAnswer } from "../adapters/no-answer.ts";
import { QueueStore } from "../adapters/queue-store.ts";
import { suspendThisProcess } from "../adapters/suspend.ts";
import {
  type JobStatus,
  type LaneStatus,
  memoryShares,
  type QueueStatus,
  seenView,
  settledView,
} from "../app/queue-status.ts";
import { groupBySession } from "../app/session-view.ts";
import type { Share } from "../domain/machine.ts";
import type { HelpEntry } from "./help-entry.ts";
import { rulesNotice } from "./machine-rules.ts";
import { meniskFile } from "./menisk-file.ts";
import { type Fit, PRESSURE, type ScreenData, summaryLine, threadsDoc } from "./status-threads.ts";
import { type Block, b, type Column, type Doc, type Row, v } from "./terminal/blocks.ts";
import { fitted, showLive } from "./terminal/screen.ts";
import type { Terminal } from "./terminal/terminal.ts";
import { newerThanThis, noticeOf } from "./update-notice.ts";

export const STATUS_HELP: HelpEntry = {
  name: "status",
  about:
    "What runs and what waits, in the order it will be served, printed once. --live opens a screen by session that stays up until you press q: it needs a terminal on input and output. At a terminal, once a day, it also asks which version is the latest and says so when yours is older (MENISK_NO_UPDATE_CHECK=1 turns that off).",
  options: "--json  --live",
};

/** How often the live screen reads the queue again. */
const EVERY = 1000;
/** How long a reading waits for a writer of the queue: it is asked again a second later. */
const READ_WAIT = 500;
/** The lines under the picture: a blank one and the way out. */
const FOOTER = 2;
/** Failures of one reading in a row that the screen waits out: the queue is busy, or was just deleted. */
const PATIENCE = 5;

export async function status(args: string[], terminal: Terminal): Promise<number> {
  const { values } = parseArgs({
    args,
    options: {
      json: { type: "boolean", default: false },
      live: { type: "boolean", default: false },
    },
  });
  const store = new QueueStore(meniskFile("queue.db"));
  try {
    // The line is for a person: an agent reads status through a pipe and would take "menisk update" for an order.
    const latest = await newerThanThis(store, terminal.person);
    const notice = rulesNotice();
    const extra: Block[] = [
      ...(notice ? [notice] : []),
      ...(terminal.person && latest ? [noticeOf(latest)] : []),
    ];
    if (values.live && terminal.interactive) {
      // On a new machine nothing made the queue yet: a reader only reads.
      store.make();
      store.close();
      return await live(terminal, extra);
    }
    // Asked for and not possible: said once, on the channel that is not the answer.
    if (values.live)
      console.error(
        "menisk: --live needs a terminal for both input and output, and not --json. Printed once.",
      );
    const view = await settledView(store);
    const names = terminal.person ? namesOf(await openSessions()) : new Map<number, string>();
    const json = {
      ...view.status,
      notice: notice ? terminal.render([notice]) : undefined,
      newerVersion: latest ?? null,
    };
    console.log(terminal.print({ doc: [...statusDoc(view.status, names), ...extra], json }));
    return 0;
  } finally {
    store.close();
  }
}

/** The names the agents give their sessions, by pid. */
function namesOf(open: ReadonlyMap<number, SessionFacts>): Map<number, string> {
  return new Map([...open].flatMap(([pid, { name }]) => (name ? [[pid, name] as const] : [])));
}

/** One reading of the queue and of the agents, for the screen. */
async function lookAt(store: QueueStore): Promise<ScreenData> {
  const view = seenView(store);
  return { view, sessions: groupBySession(view, await openSessions()) };
}

async function live(terminal: Terminal, extra: readonly Block[]): Promise<number> {
  const reader = QueueStore.reading(meniskFile("queue.db"), READ_WAIT);
  try {
    // The first reading is made before the screen opens, so that it never shows nothing and its failure is plain.
    let data = await lookAt(reader);
    let failed = 0;
    const doc = (shown?: Fit) => threadsDoc(data, extra, shown);
    return await showLive(
      {
        async look() {
          try {
            data = await lookAt(reader);
            failed = 0;
          } catch (error) {
            if (!(error instanceof NoAnswer) || ++failed >= PATIENCE) throw error;
          }
        },
        lines: (columns, rows) => {
          const at = terminal.resized(columns);
          const draw = (shown: Fit) => at.render(doc(shown)).split("\n");
          const room = rows - FOOTER;
          // The most of a count that fits above the footer: the others are counted, not cut in the middle.
          const most = (limit: number, fitsWith: (count: number) => boolean) => {
            let [fits, over] = [0, limit + 1];
            while (over - fits > 1) {
              const middle = Math.floor((fits + over) / 2);
              if (fitsWith(middle)) fits = middle;
              else over = middle;
            }
            return fits;
          };
          // The key of the bar keeps the lines that fit with one session, so that it never hides them all; the sessions fill the rest.
          const jobs = most(
            memoryShares(data.view.status).jobs.length,
            (count) =>
              draw({ sessions: Math.min(1, data.sessions.length), jobs: count }).length <= room,
          );
          const sessions = most(
            data.sessions.length,
            (count) => draw({ sessions: count, jobs }).length <= room,
          );
          return fitted(
            draw({ sessions, jobs }),
            at.render([b.note(["q to leave"])]),
            rows,
            (hidden) =>
              at.render([b.note([`${hidden} more ${hidden === 1 ? "line" : "lines"} hidden`])]),
          );
        },
        last: () => terminal.render(doc()),
      },
      { every: EVERY, suspend: suspendThisProcess },
    );
  } finally {
    reader.close();
  }
}

const LANE_TITLE = { small: "Small jobs", large: "Large jobs" };

const COLUMNS: readonly Column[] = [
  { head: "STATE", key: "state", of: "state" },
  { head: "TIME", key: "time", of: "duration" },
  { head: "MEMORY", key: "memory", of: "size", drop: 1 },
  { head: "PROJECT", key: "project", of: "folder", drop: 2 },
  { head: "SESSION", key: "session", of: "session", drop: 3 },
  { head: "COMMAND", key: "command", of: "command", flex: true },
];

export function statusDoc(
  { capacity, pressure, lanes }: QueueStatus,
  names: ReadonlyMap<number, string>,
): Doc {
  const waiting = lanes.reduce((sum, lane) => sum + lane.waiting.length, 0);
  const alert = PRESSURE[pressure];
  return [
    b.summary([summaryLine(lanes)]),
    ...(alert ? [b.warning([alert])] : []),
    ...lanes.flatMap((lane) => laneBlocks(lane, capacity[lane.lane], names)),
    ...(waiting > 0 ? [b.legend(["~ is the memory a waiting job is expected to need."])] : []),
  ];
}

function laneBlocks(lane: LaneStatus, limit: Share, names: ReadonlyMap<number, string>): Block[] {
  const title = LANE_TITLE[lane.lane];
  const together = [v.size(limit.memory), " together"];
  if (lane.running.length + lane.waiting.length === 0) {
    return [b.section(title, [`up to ${limit.jobs} at once, `, ...together])];
  }
  const measured = lane.running.filter((job) => typeof job.used === "number");
  const used = measured.reduce((sum, job) => sum + (job.used as number), 0);
  const unknown = lane.running.length - measured.length;
  const session = (job: JobStatus) => v.session(job.session, names.get(job.session));
  const common = (job: JobStatus): Row => [v.folder(job.folder), session(job), v.command(job.line)];
  return [
    b.section(title, [
      `${lane.running.length} running, ${lane.waiting.length} waiting, `,
      v.size(used),
      unknown > 0 ? ` used, ${unknown} unknown, of ` : " used of ",
      v.size(limit.memory),
      `, ${limit.jobs} at once at most`,
    ]),
    b.table(COLUMNS, [
      ...lane.running.map((job) => [
        v.state("running"),
        v.duration(job.ran),
        typeof job.used === "number" ? v.size(job.used) : v.unknown(),
        ...common(job),
      ]),
      ...lane.waiting.map((job, at) => [
        v.state(job.priority ? "priority" : "waiting", at + 1),
        v.duration(job.waited),
        v.expected(job.estimate),
        ...common(job),
      ]),
    ]),
  ];
}
