import { parseArgs } from "node:util";
import { QueueStore } from "../adapters/queue-store.ts";
import {
  type JobStatus,
  type LaneStatus,
  type QueueStatus,
  queueStatus,
} from "../app/queue-status.ts";
import type { Share } from "../domain/machine.ts";
import type { Pressure } from "../domain/queue.ts";
import { duration, gigabytes } from "./format.ts";
import { rulesNotice } from "./machine-rules.ts";
import { meniskFile } from "./menisk-file.ts";
import { newerThanThis, noticeOf } from "./update-notice.ts";

const LINE_WIDTH = 140;

export const STATUS_HELP = `menisk status [--json]
  What runs and what waits, in the order it will be served. At a terminal, once a day, it also asks which
  version is the latest and says so when yours is older (MENISK_NO_UPDATE_CHECK=1 turns that off).`;

export async function status(args: string[]): Promise<string> {
  const { values } = parseArgs({ args, options: { json: { type: "boolean", default: false } } });
  const store = new QueueStore(meniskFile("queue.db"));
  try {
    const report = await queueStatus(store);
    const notice = rulesNotice();
    // The line is for a person: an agent reads status through a pipe and would take "menisk update" for an order.
    const person = process.stdout.isTTY === true && !values.json;
    const latest = await newerThanThis(store, person);
    if (values.json) return JSON.stringify({ ...report, notice, newerVersion: latest ?? null });
    return [render(report), notice, person && latest ? noticeOf(latest) : undefined]
      .filter(Boolean)
      .join("\n");
  } finally {
    store.close();
  }
}

const PRESSURE: Record<Pressure, string[]> = {
  normal: [],
  warning: ["the machine is short of memory: large jobs run one at a time"],
  critical: ["the machine is out of memory: a job starts only when none runs"],
};

export function render({ capacity: { large, small }, pressure, lanes }: QueueStatus): string {
  const limits = {
    small: limitOf(small),
    large: limitOf(large),
  };
  const lines = lanes.flatMap(({ lane, running, waiting }) => [
    `${lane} jobs, ${limits[lane]}`,
    ...laneRows({ lane, running, waiting }),
  ]);
  return [...lines, ...PRESSURE[pressure]].join("\n");
}

const limitOf = ({ jobs, memory }: Share) => `${jobs} at once, ${gigabytes(memory)} together`;

function laneRows({ running, waiting }: LaneStatus): string[] {
  if (running.length + waiting.length === 0) return ["  empty"];
  return [
    row("", "RAN", "WAITED", "NEEDS", "USES", "SESSION", "COMMAND"),
    ...running.map((job) =>
      jobRow("RUN", duration(job.ran), job.used === null ? "?" : gigabytes(job.used), job),
    ),
    ...waiting.map((job) => jobRow("WAIT", "", "", job)),
  ];
}

function jobRow(state: string, ran: string, used: string, job: JobStatus): string {
  const line = job.line.replaceAll(/\s+/g, " ").slice(0, LINE_WIDTH);
  const command = `${job.priority ? "(priority) " : ""}${line}  [${job.folder}]`;
  const needs = gigabytes(job.estimate);
  return row(state, ran, duration(job.waited), needs, used, String(job.session), command);
}

const row = (
  state: string,
  ran: string,
  waited: string,
  needs: string,
  used: string,
  session: string,
  command: string,
) =>
  `  ${state.padEnd(4)} ${ran.padStart(8)} ${waited.padStart(8)} ${needs.padStart(8)} ${used.padStart(8)} ${session.padStart(8)}  ${command}`;
