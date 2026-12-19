import { parseArgs } from "node:util";
import { Busy, NoAnswer } from "../adapters/no-answer.ts";
import { QueueStore } from "../adapters/queue-store.ts";
import { suspendThisProcess } from "../adapters/suspend.ts";
import {
  type JobStatus,
  type LaneStatus,
  type QueueStatus,
  seenView,
  settledView,
} from "../app/queue-status.ts";
import { readSessions } from "../app/session-view.ts";
import type { Share } from "../domain/machine.ts";
import { agentOfThisCommand } from "./agent-above.ts";
import type { HelpEntry } from "./help-entry.ts";
import { rulesNotice } from "./machine-rules.ts";
import { meniskFile } from "./menisk-file.ts";
import { PRESSURE, type ScreenData, summaryLine, threadsDoc } from "./status-threads.ts";
import { type Block, b, type Column, type Doc, type Row, v } from "./terminal/blocks.ts";
import { fitted, showLive } from "./terminal/screen.ts";
import type { Terminal } from "./terminal/terminal.ts";
import { newerThanThis, noticeOf } from "./update-notice.ts";

export const STATUS_HELP: HelpEntry = {
  name: "status",
  about:
    "What runs and what waits, in the order it will be served. At a terminal it is a live screen by session: q leaves. Through a pipe or under an agent it prints once. At a terminal, once a day, it also asks which version is the latest and says so when yours is older (MENISK_NO_UPDATE_CHECK=1 turns that off).",
  options: "--json",
};

/** How often the live screen reads the queue again. */
const EVERY = 1000;

export async function status(args: string[], terminal: Terminal): Promise<number> {
  const { values } = parseArgs({ args, options: { json: { type: "boolean", default: false } } });
  const store = new QueueStore(meniskFile("queue.db"));
  try {
    const view = await settledView(store);
    const notice = rulesNotice();
    // The line is for a person: an agent reads status through a pipe and would take "menisk update" for an order.
    const latest = await newerThanThis(store, terminal.person && !values.json);
    const extra: Block[] = [
      ...(notice ? [notice] : []),
      ...(terminal.person && latest ? [noticeOf(latest)] : []),
    ];
    if (!terminal.person || values.json) {
      const doc: Doc = [...statusDoc(view.status, new Map()), ...extra];
      const json = {
        ...view.status,
        notice: notice ? terminal.render([notice]) : undefined,
        newerVersion: latest ?? null,
      };
      console.log(terminal.print({ doc, json }));
      return 0;
    }
    const first: ScreenData = {
      view,
      sessions: await readSessions(store, view.status),
      now: Date.now(),
    };
    const doc = (data: ScreenData, shown?: number) => threadsDoc(data, extra, shown);
    if (!terminal.interactive || underAnAgent()) {
      console.log(terminal.print({ doc: doc(first) }));
      return 0;
    }
    store.close();
    return await live(terminal, first, doc);
  } finally {
    store.close();
  }
}

/** A person is there only when no agent started this command: one that gives it a pseudo terminal would wait for ever. */
function underAnAgent(): boolean {
  try {
    return agentOfThisCommand() !== undefined;
  } catch (error) {
    // The system does not list its processes: it cannot be told, so it prints once.
    if (error instanceof NoAnswer) return true;
    throw error;
  }
}

/** The lines under the picture: a blank one and the way out. */
const FOOTER = 2;

/** Failures of one reading in a row that the screen waits out: the queue is busy, or was just deleted. */
const PATIENCE = 5;

async function live(
  terminal: Terminal,
  first: ScreenData,
  doc: (data: ScreenData, shown?: number) => Doc,
): Promise<number> {
  const reader = QueueStore.reading(meniskFile("queue.db"));
  let data = first;
  let failed = 0;
  try {
    return await showLive(
      {
        async look() {
          try {
            const view = seenView(reader);
            data = { view, sessions: await readSessions(reader, view.status), now: Date.now() };
            failed = 0;
          } catch (error) {
            if (!(error instanceof Busy || error instanceof NoAnswer) || ++failed >= PATIENCE)
              throw error;
          }
        },
        lines: (columns, rows) => {
          const at = terminal.resized(columns);
          const draw = (shown: number) => at.render(doc(data, shown)).split("\n");
          // The most sessions that fit above the footer: the others are counted, not cut in the middle.
          let [fits, over] = [0, data.sessions.length + 1];
          while (over - fits > 1) {
            const middle = Math.floor((fits + over) / 2);
            if (draw(middle).length <= rows - FOOTER) fits = middle;
            else over = middle;
          }
          return fitted(draw(fits), at.render([b.note(["q to leave"])]), rows, (hidden) =>
            at.render([b.note([`${hidden} more ${hidden === 1 ? "line" : "lines"} hidden`])]),
          );
        },
        last: () => terminal.render(doc(data)),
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
