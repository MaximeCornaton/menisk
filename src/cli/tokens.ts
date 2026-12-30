import { join } from "node:path";
import { parseArgs } from "node:util";
import { CLAUDE_CODE } from "../adapters/agents/claude.ts";
import { clock } from "../adapters/clock.ts";
import { UsageStore } from "../adapters/usage-store.ts";
import { indexTranscripts } from "../app/index-transcripts.ts";
import { SPLITS, type Split, type TokenReport, tokenReport } from "../app/token-report.ts";
import { totalCost } from "../domain/prices.ts";
import { DAY } from "../domain/units.ts";
import { isEstimated, type Usage } from "../domain/usage.ts";
import { positive } from "./arguments.ts";
import type { HelpEntry } from "./help-entry.ts";
import { meniskFile } from "./menisk-file.ts";
import { processActs, processConnections } from "./process-acts.ts";
import { b, type Doc, type Report, v } from "./terminal/blocks.ts";
import { adviceBlocks } from "./token-advice.ts";
import { UsageError } from "./usage-error.ts";

const SPLIT_NAMES = Object.keys(SPLITS);

/** What each option is worth when it is not given. */
export const TOKENS_DEFAULTS = { days: 7, split: "session", top: 10 } as const satisfies {
  days: number;
  split: Split;
  top: number;
};

const TOKENS_OPTIONS = {
  days: { type: "string", default: String(TOKENS_DEFAULTS.days) },
  by: { type: "string", default: TOKENS_DEFAULTS.split },
  top: { type: "string", default: String(TOKENS_DEFAULTS.top) },
  json: { type: "boolean", default: false },
} as const;

export const TOKENS_HELP: HelpEntry = {
  name: "tokens",
  about: "What Claude Code consumed on this machine, in dollars at API prices.",
  options: `--days ${TOKENS_DEFAULTS.days}  --by ${SPLIT_NAMES.join("|")}  --top ${TOKENS_DEFAULTS.top}  --json`,
  reads: TOKENS_OPTIONS,
};

export async function tokens(args: string[]): Promise<Report> {
  const { values } = parseArgs({
    args,
    options: TOKENS_OPTIONS,
  });
  const days = positive("--days", values.days);
  const top = positive("--top", values.top);
  const split = values.by;
  if (!isSplit(split)) throw new UsageError(`--by takes ${SPLIT_NAMES.join(", ")}`);

  const acts = await processActs("usage");
  const store = new UsageStore(meniskFile("usage.db"), processConnections);
  try {
    const unread = indexTranscripts(join(CLAUDE_CODE.folder(), "projects"), store, acts);
    const until = clock.now().wall;
    const report = tokenReport(store, acts, { since: until - days * DAY, until }, split);
    return { doc: tokensDoc(report, { days, split, top }, unread), json: { ...report, unread } };
  } finally {
    store.close();
  }
}

const isSplit = (value: string): value is Split => Object.hasOwn(SPLITS, value);

/** How many models or files a warning names: the line stays one to read. */
const NAMED_AT_MOST = 3;

/** An amount of some calls. When none of them has a price there is none to show: never $0.00, as if free. */
const amount = ({ calls, unpriced }: Usage, usd: number, estimated: boolean) =>
  calls === unpriced ? v.none() : v.money(usd, estimated);

const costValue = (usage: Usage) => amount(usage, totalCost(usage.cost), isEstimated(usage));

const againValue = (usage: Usage) => {
  const { rebuilt, rebuiltEstimated } = usage;
  return amount(
    usage,
    rebuilt.expired + rebuilt.changed,
    rebuiltEstimated.expired || rebuiltEstimated.changed,
  );
};

function fewNamed(names: readonly string[]): string {
  const sorted = [...names].sort((a, z) => a.localeCompare(z));
  const more = sorted.length - NAMED_AT_MOST;
  const named = sorted.slice(0, NAMED_AT_MOST).join(", ");
  return more > 0 ? `${named} and ${more} more` : named;
}

/** What was passed over, said once, whatever the days hold. */
const unreadWarning = (unread: readonly string[]): Doc =>
  unread.length > 0
    ? [b.warning([`${fewNamed(unread)}. These amounts may lack what was not read.`])]
    : [];

export function tokensDoc(
  { total, groups, oneHourCache }: TokenReport,
  { days, split, top }: { days: number; split: Split; top: number },
  unread: readonly string[] = [],
): Doc {
  if (!total) return [b.summary([`No call in the last ${days} days.`]), ...unreadWarning(unread)];
  const cost = totalCost(total.cost);
  const share = (part: number) => v.percent(part, cost);
  const { cacheRead, cacheWrite, output, input } = total.cost;
  const { expired, changed } = total.rebuiltEstimated;
  const standIns = Object.entries(total.pricedAs).sort(([a], [z]) => a.localeCompare(z));
  const column = split.toUpperCase();
  return [
    b.summary([costValue(total), ` at API prices in the last ${days} days.`]),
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
          againValue(total),
          ": ",
          amount(total, total.rebuilt.expired, expired),
          " after an expired cache, ",
          amount(total, total.rebuilt.changed, changed),
          " after a changed context",
        ],
      },
    ]),
    ...(standIns.length > 0
      ? [
          b.warning([
            `No price of its own, so the newest of its family: ${standIns
              .map(([model, as]) => `${model} at the price of ${as}`)
              .join(", ")}.`,
          ]),
        ]
      : []),
    ...unreadWarning(unread),
    ...(total.unpriced > 0
      ? [
          b.warning([
            v.count(total.unpriced),
            ` calls have no known price and are not in these amounts: ${fewNamed(total.unpricedModels)}.`,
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
          costValue(usage),
          v.count(usage.calls),
          v.tokens(usage.context),
          againValue(usage),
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
    ...adviceBlocks(oneHourCache, days),
    b.signs(),
  ];
}
