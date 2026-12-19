import { parseArgs } from "node:util";
import { sessionName } from "../adapters/agents/index.ts";
import { QueueStore } from "../adapters/queue-store.ts";
import {
  type JobStatus,
  type LaneStatus,
  type QueueStatus,
  queueStatus,
} from "../app/queue-status.ts";
import type { Share } from "../domain/machine.ts";
import type { Pressure } from "../domain/queue.ts";
import type { HelpEntry } from "./help-entry.ts";
import { rulesNotice } from "./machine-rules.ts";
import { meniskFile } from "./menisk-file.ts";
import {
  type Block,
  b,
  type Column,
  type Doc,
  type Report,
  type Row,
  v,
} from "./terminal/blocks.ts";
import type { Terminal } from "./terminal/terminal.ts";
import { newerThanThis, noticeOf } from "./update-notice.ts";

export const STATUS_HELP: HelpEntry = {
  name: "status",
  about:
    "What runs and what waits, in the order it will be served. At a terminal, once a day, it also asks which version is the latest and says so when yours is older (MENISK_NO_UPDATE_CHECK=1 turns that off).",
  options: "--json",
};

export async function status(args: string[], terminal: Terminal): Promise<Report> {
  const { values } = parseArgs({ args, options: { json: { type: "boolean", default: false } } });
  const store = new QueueStore(meniskFile("queue.db"));
  try {
    const report = await queueStatus(store);
    const notice = rulesNotice();
    // The line is for a person: an agent reads status through a pipe and would take "menisk update" for an order.
    const latest = await newerThanThis(store, terminal.person && !values.json);
    const doc: Doc = [
      ...statusDoc(report, terminal.person ? await namesOf(report.lanes) : new Map()),
      ...(notice ? [notice] : []),
      ...(terminal.person && latest ? [noticeOf(latest)] : []),
    ];
    const json = {
      ...report,
      notice: notice ? terminal.render([notice]) : undefined,
      newerVersion: latest ?? null,
    };
    return { doc, json };
  } finally {
    store.close();
  }
}

const PRESSURE: Record<Pressure, string | undefined> = {
  normal: undefined,
  warning: "The machine is short of memory: large jobs run one at a time.",
  critical: "The machine is out of memory: a job starts only when none runs.",
};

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
  const running = lanes.reduce((sum, lane) => sum + lane.running.length, 0);
  const waiting = lanes.reduce((sum, lane) => sum + lane.waiting.length, 0);
  const alert = PRESSURE[pressure];
  const summary =
    running + waiting === 0
      ? "Idle. Nothing runs and nothing waits."
      : `${running} running, ${waiting} waiting.`;
  return [
    b.summary([summary]),
    ...(alert ? [b.warning([alert])] : []),
    ...lanes.flatMap((lane) => laneBlocks(lane, capacity[lane.lane], names)),
    ...(waiting > 0 ? [b.legend(["~ is the memory a waiting job is expected to need."])] : []),
  ];
}

/** A lane in which one job may take more than half of it holds one at a time, whatever its count says. */
const atOnce = (limit: Share | (Share & { each: number })): number =>
  "each" in limit && limit.each * 2 > limit.memory ? 1 : limit.jobs;

function laneBlocks(
  lane: LaneStatus,
  limit: Share | (Share & { each: number }),
  names: ReadonlyMap<number, string>,
): Block[] {
  const title = LANE_TITLE[lane.lane];
  const together = [v.size(limit.memory), " together"];
  if (lane.running.length + lane.waiting.length === 0) {
    return [b.section(title, [`up to ${atOnce(limit)} at once, `, ...together])];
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
      `, ${atOnce(limit)} at once at most`,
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

/** What each agent calls its sessions, for the sessions that are in the queue. */
export async function namesOf(lanes: readonly LaneStatus[]): Promise<Map<number, string>> {
  const names = new Map<number, string>();
  const sessions = new Set(
    lanes.flatMap((lane) => [...lane.running, ...lane.waiting]).map((job) => job.session),
  );
  for (const session of sessions) {
    const name = await sessionName(session);
    if (name) names.set(session, name);
  }
  return names;
}
