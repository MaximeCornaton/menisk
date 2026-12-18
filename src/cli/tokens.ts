import { join } from "node:path";
import { parseArgs } from "node:util";
import { CLAUDE_CODE } from "../adapters/agents/claude.ts";
import { UsageStore } from "../adapters/usage-store.ts";
import { indexTranscripts } from "../app/index-transcripts.ts";
import { SPLITS, type Split, type TokenReport, tokenReport } from "../app/token-report.ts";
import { totalCost } from "../domain/prices.ts";
import type { Usage } from "../domain/usage.ts";
import { positive } from "./arguments.ts";
import { meniskFile } from "./menisk-file.ts";
import { UsageError } from "./usage-error.ts";

const DAY = 86_400_000;
const SPLIT_NAMES = Object.keys(SPLITS);

export const TOKENS_HELP = `menisk tokens [--days 7] [--by ${SPLIT_NAMES.join("|")}] [--top 10] [--json]
  What Claude Code consumed on this machine, in dollars at API prices.`;

export function tokens(args: string[]): string {
  const { values } = parseArgs({
    args,
    options: {
      days: { type: "string", default: "7" },
      by: { type: "string", default: "session" },
      top: { type: "string", default: "10" },
      json: { type: "boolean", default: false },
    },
  });
  const days = positive("--days", values.days);
  const top = positive("--top", values.top);
  const split = values.by;
  if (!isSplit(split)) throw new UsageError(`--by takes ${SPLIT_NAMES.join(", ")}`);

  const store = new UsageStore(meniskFile("usage.db"));
  try {
    indexTranscripts(join(CLAUDE_CODE.folder(), "projects"), store);
    const report = tokenReport(store, Date.now() - days * DAY, split);
    return values.json ? JSON.stringify(report) : render(report, { days, split, top });
  } finally {
    store.close();
  }
}

const isSplit = (value: string): value is Split => Object.hasOwn(SPLITS, value);

export function render(
  { total, groups }: TokenReport,
  { days, split, top }: { days: number; split: Split; top: number },
): string {
  if (!total) return `No call in the last ${days} days.`;
  const cost = totalCost(total.cost);
  const share = (part: number) => (cost > 0 ? `${Math.round((100 * part) / cost)}%` : "0%");
  const { cacheRead, cacheWrite, output, input } = total.cost;
  const lines = [
    `Last ${days} days: ${dollars(cost)} at API prices, ${total.calls} calls, ${thousands(total.context)} tokens read per call`,
    `  cache read ${share(cacheRead)}, cache write ${share(cacheWrite)}, output ${share(output)}, input ${share(input)}`,
    `  paid again: ${dollars(total.rebuilt.expired)} after an expired cache, ${dollars(total.rebuilt.changed)} after a changed context`,
  ];
  if (total.unpriced > 0) {
    lines.push(`  ${total.unpriced} calls have no known price and are not in these amounts`);
  }
  lines.push("", row("COST", "CALLS", "CONTEXT", "PAID AGAIN", split.toUpperCase()));
  for (const { label, usage } of groups.slice(0, top)) lines.push(groupRow(label, usage));
  if (groups.length > top) lines.push(`... ${groups.length - top} more (--top)`);
  return lines.join("\n");
}

function groupRow(label: string, usage: Usage): string {
  return row(
    dollars(totalCost(usage.cost)),
    String(usage.calls),
    thousands(usage.context),
    dollars(usage.rebuilt.expired + usage.rebuilt.changed),
    label.slice(0, 60),
  );
}

const row = (cost: string, calls: string, context: string, again: string, label: string) =>
  `${cost.padStart(9)} ${calls.padStart(7)} ${context.padStart(8)} ${again.padStart(11)}  ${label}`;
const dollars = (amount: number) => `$${amount.toFixed(amount < 100 ? 2 : 0)}`;
const thousands = (amount: number) => `${Math.round(amount / 1000)}k`;
