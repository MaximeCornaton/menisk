import { join } from "node:path";
import { parseArgs } from "node:util";
import { CLAUDE_CODE } from "../adapters/agents/claude.ts";
import { clock } from "../adapters/clock.ts";
import { UsageStore } from "../adapters/usage-store.ts";
import { indexTranscripts } from "../app/index-transcripts.ts";
import { SPLITS, type Split, type TokenReport, tokenReport } from "../app/token-report.ts";
import { totalCost } from "../domain/prices.ts";
import { DAY } from "../domain/units.ts";
import { positive } from "./arguments.ts";
import type { HelpEntry } from "./help-entry.ts";
import { meniskFile } from "./menisk-file.ts";
import { processActs, processConnections } from "./process-acts.ts";
import { b, type Doc, type Report, v } from "./terminal/blocks.ts";
import { UsageError } from "./usage-error.ts";

const SPLIT_NAMES = Object.keys(SPLITS);

/** What each option is worth when it is not given. */
export const TOKENS_DEFAULTS = { days: 7, split: "session", top: 10 } as const satisfies {
  days: number;
  split: Split;
  top: number;
};

export const TOKENS_HELP: HelpEntry = {
  name: "tokens",
  about: "What Claude Code consumed on this machine, in dollars at API prices.",
  options: `--days ${TOKENS_DEFAULTS.days}  --by ${SPLIT_NAMES.join("|")}  --top ${TOKENS_DEFAULTS.top}  --json`,
};

export async function tokens(args: string[]): Promise<Report> {
  const { values } = parseArgs({
    args,
    options: {
      days: { type: "string", default: String(TOKENS_DEFAULTS.days) },
      by: { type: "string", default: TOKENS_DEFAULTS.split },
      top: { type: "string", default: String(TOKENS_DEFAULTS.top) },
      json: { type: "boolean", default: false },
    },
  });
  const days = positive("--days", values.days);
  const top = positive("--top", values.top);
  const split = values.by;
  if (!isSplit(split)) throw new UsageError(`--by takes ${SPLIT_NAMES.join(", ")}`);

  const acts = await processActs("usage");
  const store = new UsageStore(meniskFile("usage.db"), processConnections);
  try {
    indexTranscripts(join(CLAUDE_CODE.folder(), "projects"), store, acts);
    const report = tokenReport(store, acts, clock.now().wall - days * DAY, split);
    return { doc: tokensDoc(report, { days, split, top }), json: report };
  } finally {
    store.close();
  }
}

const isSplit = (value: string): value is Split => Object.hasOwn(SPLITS, value);

export function tokensDoc(
  { total, groups }: TokenReport,
  { days, split, top }: { days: number; split: Split; top: number },
): Doc {
  if (!total) return [b.summary([`No call in the last ${days} days.`])];
  const cost = totalCost(total.cost);
  const share = (part: number) => v.percent(part, cost);
  const { cacheRead, cacheWrite, output, input } = total.cost;
  const again = (usage: { rebuilt: { expired: number; changed: number } }) =>
    usage.rebuilt.expired + usage.rebuilt.changed;
  const column = split.toUpperCase();
  return [
    b.summary([v.money(cost), ` at API prices in the last ${days} days.`]),
    b.facts([
      {
        label: "Calls",
        text: [v.count(total.calls), ", reading ", v.tokens(total.context), " tokens each"],
      },
      {
        label: "Split",
        text: [
          "cache read ",
          share(cacheRead),
          ", cache write ",
          share(cacheWrite),
          ", output ",
          share(output),
          ", input ",
          share(input),
        ],
      },
      {
        label: "Paid again",
        text: [
          v.money(again(total)),
          ": ",
          v.money(total.rebuilt.expired),
          " after an expired cache, ",
          v.money(total.rebuilt.changed),
          " after a changed context",
        ],
      },
    ]),
    ...(total.unpriced > 0
      ? [
          b.warning([
            v.count(total.unpriced),
            " calls have no known price and are not in these amounts.",
          ]),
        ]
      : []),
    b.section(`By ${split}`),
    b.table(
      [
        { head: "COST", key: "cost", of: "money" },
        { head: "CALLS", key: "calls", of: "count" },
        { head: "CONTEXT", key: "context", of: "tokens", drop: 1 },
        { head: "PAID AGAIN", key: "again", of: "money", drop: 2 },
        { head: column, key: split, of: "text", flex: true },
      ],
      groups
        .slice(0, top)
        .map(({ key, label, usage }) => [
          v.money(totalCost(usage.cost)),
          v.count(usage.calls),
          v.tokens(usage.context),
          v.money(again(usage)),
          label === key ? v.id(label) : v.text(label),
        ]),
    ),
    ...(groups.length > top
      ? [
          b.note([
            `${groups.length - top} more: `,
            v.name(`menisk tokens --by ${split} --top ${groups.length}`),
          ]),
        ]
      : []),
  ];
}
