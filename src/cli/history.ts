import { parseArgs } from "node:util";
import { clock } from "../adapters/clock.ts";
import { historyReport } from "../app/history-report.ts";
import { blocking } from "../app/while-busy.ts";
import { ANY_COMMAND } from "../domain/default-rules.ts";
import { type Day, type Digest, HISTORY_LIFE, unnamedLeads } from "../domain/history.ts";
import { guideAt } from "../domain/project.ts";
import { recentWindow } from "../domain/retention.ts";
import { DAY } from "../domain/units.ts";
import { positive } from "./arguments.ts";
import type { HelpEntry } from "./help-entry.ts";
import { processActs } from "./process-acts.ts";
import { queueReader } from "./queue-file.ts";
import {
  b,
  type Column,
  type Doc,
  type Inline,
  type Report,
  type Row,
  v,
} from "./terminal/blocks.ts";
import { UsageError } from "./usage-error.ts";

const READ_DAYS = HISTORY_LIFE / DAY;

/** What each option is worth when it is not given. */
export const HISTORY_DEFAULTS = { days: 1 } as const;

export const HISTORY_HELP: HelpEntry = {
  name: "history",
  about:
    "What the queue did: how many commands, how long they waited (awake time), what held the memory, whether runs were seen above their estimates.",
  options: `--days ${HISTORY_DEFAULTS.days}  --json`,
};

export async function history(args: string[]): Promise<Report> {
  const { values } = parseArgs({
    args,
    options: {
      days: { type: "string", default: String(HISTORY_DEFAULTS.days) },
      json: { type: "boolean", default: false },
    },
  });
  const days = positive("--days", values.days);
  if (days > READ_DAYS)
    throw new UsageError(`--days takes at most ${READ_DAYS}, what history reads`);
  const reading = queueReader("none");
  try {
    const acts = await processActs("history");
    const report = acts.run("history", (act) =>
      blocking(act, (attempt) =>
        reading.readAct(attempt, () =>
          historyReport(reading, recentWindow(days * DAY, clock.now().wall)),
        ),
      ),
    );
    return { doc: historyDoc(report, days), json: { days, ...report } };
  } finally {
    reading.close();
  }
}

const columns = (first: string): Column[] => [
  { head: first, key: first.toLowerCase(), of: "text", flex: true },
  { head: "HELD", key: "held", of: "percent" },
  { head: "RUNS", key: "runs", of: "count" },
  { head: "PASSES", key: "passes", of: "count", drop: 3 },
  { head: "WAIT", key: "wait", of: "duration" },
  { head: "SLOW WAIT", key: "slow", of: "duration", drop: 2 },
  { head: "RAN", key: "ran", of: "duration", drop: 1 },
  { head: "ESTIMATE", key: "estimate", of: "size" },
  { head: "PEAK", key: "peak", of: "size" },
  { head: "UNDER", key: "under", of: "percent" },
  { head: "MACHINE SAVED", key: "machine-saved", of: "duration", drop: 3 },
];

const sizeOf = (gb: number | null) => (gb === null ? v.none() : v.size(gb));

/** `allHeld` is what every run of the period held: HELD is a share of it. */
function row(name: string, digest: Digest, allHeld: number): Row {
  const { runs, held, kept, waited, ran, peak, estimate, measured, under, saved } = digest;
  const ran0 = runs === 0;
  return [
    v.text(name),
    held ? v.percent(held, allHeld) : v.none(),
    v.count(runs),
    kept ? v.count(kept) : v.none(),
    ran0 ? v.none() : v.duration(waited.median),
    ran0 ? v.none() : v.duration(waited.ninetieth),
    ran0 ? v.none() : v.duration(ran.median),
    sizeOf(estimate.median),
    sizeOf(peak.median),
    v.percent(under, measured),
    saved ? v.duration(saved) : v.none(),
  ];
}

/** The runs above their estimate, among the measured ones, and how many ran without counting. */
function memoryWords({ runs, measured, under }: Digest): Inline {
  if (measured === 0) return ["no run was measured"];
  return [
    v.count(under),
    " of ",
    v.count(measured),
    measured === 1 ? " measured run" : " measured runs",
    " seen above the estimate (",
    v.percent(under, measured),
    ")",
    ...(runs > measured ? [", ", v.count(runs - measured), " not counted"] : []),
  ];
}

export function historyDoc({ total, lanes, classes }: Day, days: number): Doc {
  const span = days === 1 ? "24 hours" : `${days} days`;
  if (total.runs + total.kept === 0) return [b.summary([`No command in the last ${span}.`])];
  const passed =
    total.kept === 0
      ? []
      : [
          ", ",
          v.count(total.kept),
          " more passed without running",
          ...(total.saved > 0
            ? [" (about ", v.duration(total.saved), " of machine time saved)"]
            : []),
        ];
  return [
    b.summary([
      `Last ${span}: `,
      v.count(total.runs),
      total.runs === 1 ? " command ran" : " commands ran",
      ...passed,
      ".",
    ]),
    b.facts([
      // With no run, there is no wait to tell: the passes have theirs.
      ...(total.runs === 0
        ? []
        : [
            {
              label: "Wait",
              text: [
                "half waited ",
                v.duration(total.waited.median),
                " or less, 9 in 10 waited ",
                v.duration(total.waited.ninetieth),
                " or less",
              ],
            },
          ]),
      ...(total.kept === 0
        ? []
        : [
            {
              label: "Passes",
              text: [
                "answered in ",
                v.duration(total.keptWaited.median),
                " for half, ",
                v.duration(total.keptWaited.ninetieth),
                " for 9 in 10",
              ],
            },
          ]),
      { label: "Memory", text: memoryWords(total) },
    ]),
    b.section("By lane"),
    b.table(
      columns("LANE"),
      lanes.map((lane) => row(lane.lane, lane, total.held)),
    ),
    b.section("By class"),
    b.table(
      columns("CLASS"),
      classes.map((one) => row(one.class, one, total.held)),
    ),
    b.legend([
      "HELD is the share of the memory held: what each run booked, times the time it ran. WAIT, RAN, ESTIMATE and PEAK are medians; the times leave out the sleep of the machine. SLOW WAIT is what 9 in 10 waited under. UNDER is the share of the measured runs seen above their estimate: a run that ended before its first measure, was stopped or ran away is not measured. PASSES did not run; MACHINE SAVED is the time they would have run, from their usual one.",
    ]),
    ...(unnamedLeads(classes)
      ? [
          b.note([
            v.name(ANY_COMMAND.class),
            " is every command no rule describes. A rule of your own names them: ",
            guideAt("your-own-rules"),
          ]),
        ]
      : []),
    ...(total.older === 0
      ? []
      : [
          b.note([
            "Rows whose times count the sleep of the machine: ",
            v.count(total.older),
            " (an older menisk wrote them, or the machine could not read its awake time). They are in the times as measured.",
          ]),
        ]),
    b.note([
      "The largest peaks and every unrounded figure: ",
      v.name("menisk history --json"),
      ".",
    ]),
  ];
}
