import { parseArgs } from "node:util";
import { QueueStore } from "../adapters/queue-store.ts";
import { historyReport } from "../app/history-report.ts";
import { type Day, type Digest, HISTORY_LIFE } from "../domain/history.ts";
import { positive } from "./arguments.ts";
import { duration, gigabytes } from "./format.ts";
import { meniskFile } from "./menisk-file.ts";
import { UsageError } from "./usage-error.ts";

const DAY = 86_400_000;
const KEPT_DAYS = HISTORY_LIFE / DAY;

export const HISTORY_HELP = `menisk history [--days 1] [--json]
  What the queue did: how many commands, how long they waited, whether the estimates were right.`;

export async function history(args: string[]): Promise<string> {
  const { values } = parseArgs({
    args,
    options: { days: { type: "string", default: "1" }, json: { type: "boolean", default: false } },
  });
  const days = positive("--days", values.days);
  if (days > KEPT_DAYS) throw new UsageError(`--days takes at most ${KEPT_DAYS}, what is kept`);
  const store = new QueueStore(meniskFile("queue.db"));
  try {
    const report = store.transaction(() => historyReport(store, Date.now() - days * DAY));
    return values.json ? JSON.stringify({ days, ...report }) : render(report, days);
  } finally {
    store.close();
  }
}

export function render({ total, lanes, classes }: Day, days: number): string {
  const span = days === 1 ? "24 hours" : `${days} days`;
  if (total.runs + total.kept === 0) return `No command in the last ${span}.`;
  const heads = [
    "RUNS",
    "WAIT 50%",
    "WAIT 90%",
    "RAN 50%",
    "PEAK MAX",
    "ESTIMATE/PEAK",
    "UNDER",
    "SAVED",
  ];
  return [
    `Last ${span}: ${total.runs} commands ran, ${total.kept} not run because they had passed${saved(total)}`,
    `  waited ${duration(total.waited.median)} in the median, ${duration(total.waited.ninetieth)} for 9 in 10`,
    ...followed(total),
    `  ${wrong(total)}`,
    "",
    row("LANE", heads),
    ...lanes.map((lane) => digestRow(lane.lane, lane)),
    "",
    row("CLASS", heads),
    ...classes.map((one) => digestRow(one.class, one)),
  ].join("\n");
}

const saved = ({ saved: time }: Digest) =>
  time > 0 ? `, about ${duration(time)} of machine time saved` : "";

const followed = ({ kept, keptWaited }: Digest) =>
  kept === 0
    ? []
    : [
        `  passes answered after ${duration(keptWaited.median)} in the median, ${duration(keptWaited.ninetieth)} for 9 in 10`,
      ];

const wrong = ({ runs, under }: Digest) =>
  under === 0
    ? "no run needed more memory than expected"
    : `${under} of ${runs} runs needed more memory than expected`;

function digestRow(name: string, digest: Digest): string {
  const { runs, kept, waited, ran, peak, estimate, under } = digest;
  return row(name, [
    String(runs),
    duration(waited.median),
    duration(waited.ninetieth),
    duration(ran.median),
    gigabytes(peak.largest),
    runs === 0 ? "" : `${gigabytes(estimate.median)}/${gigabytes(peak.median)}`,
    String(under),
    kept === 0 ? "" : `${kept} (${duration(digest.saved)})`,
  ]);
}

const WIDTHS = [6, 9, 9, 9, 9, 13, 6, 14];
const row = (name: string, cells: string[]) =>
  `${name.slice(0, 24).padEnd(24)} ${cells.map((cell, at) => cell.padStart(WIDTHS[at] ?? 0)).join(" ")}`;
