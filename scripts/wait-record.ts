// Reads the record of waits, for the person who tunes the waits: `bun scripts/wait-record.ts [--days 7]`.
// Not part of the program.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { waitRecordFolder } from "../src/cli/wait-record-folder.ts";
import { ACT_WAITS } from "../src/domain/acts.ts";
import { quietly } from "../src/domain/quietly.ts";
import {
  countedOf,
  dayOf,
  decodeLine,
  filesAsOf,
  type HistogramLine,
  isFull,
  isRecorded,
  mergedByBudget,
  type Quantile,
  quantileOf,
  RECORD_DAYS,
  servedOf,
  shareAbove,
  WAIT_BOUNDS,
} from "../src/domain/wait-record.ts";

const PERCENTILES = [50, 90, 99];

const UNRECORDED = Object.entries(ACT_WAITS)
  .filter(([, row]) => !isRecorded(row))
  .map(([name]) => name);

const NOT_COUNTED = `Not counted: the acts ${UNRECORDED.join(" and ")}, acts that took no lock because theirs failed for another reason than being held, processes killed with SIGKILL, and status, history and tokens ended by a signal.`;

const { values } = parseArgs({ options: { days: { type: "string", default: `${RECORD_DAYS}` } } });
const days = Number(values.days);
if (!Number.isInteger(days) || days < 1 || days > RECORD_DAYS) {
  console.error(`--days takes a whole number from 1 to ${RECORD_DAYS}, what is kept`);
  process.exit(2);
}

function namesIn(folder: string): string[] {
  return statSync(folder, { throwIfNoEntry: false })?.isDirectory() ? readdirSync(folder) : [];
}

const folder = waitRecordFolder();
const lines: HistogramLine[] = [];
const capped: string[] = [];
const refused: string[] = [];
let unread = 0;
const { within, ahead } = filesAsOf(namesIn(folder), dayOf(Date.now()), days);
for (const name of within.sort()) {
  const file = join(folder, name);
  const content = quietly(() => readFileSync(file));
  if (content === undefined) {
    // Gone since it was listed (a write prunes), or not a file: nothing to tell. A file that is there is told.
    if (statSync(file, { throwIfNoEntry: false })?.isFile()) refused.push(name);
    continue;
  }
  if (isFull(content.length)) capped.push(name);
  for (const text of content.toString("utf8").split("\n").filter(Boolean)) {
    const line = decodeLine(text, ACT_WAITS);
    if (line) lines.push(line);
    else unread += 1;
  }
}

const percent = (share: number) => `${(share * 100).toFixed(1)}%`;

function said(quantile: Quantile | undefined, budget: number): string {
  if (quantile === undefined) return "-";
  if (quantile.kind === "within") return `<= ${quantile.bound} ms`;
  if (quantile.kind === "above") return `> ${quantile.bound} ms`;
  return `>= ${budget} ms`;
}

for (const group of mergedByBudget(lines)) {
  const counted = countedOf(group);
  const quantiles = PERCENTILES.map((at) => `p${at} ${said(quantileOf(group, at), group.budget)}`);
  console.log(
    `${group.act} budget ${group.budget} ms: ${counted} acts, ${servedOf(group)} served, gave up ${percent(group.gaveUp / counted)}`,
  );
  console.log(`  ${quantiles.join(", ")}`);
  const above = WAIT_BOUNDS.filter((bound) => bound < group.budget && shareAbove(group, bound) > 0);
  if (above.length > 0)
    console.log(
      `  above: ${above.map((bound) => `${bound} ms ${percent(shareAbove(group, bound))}`).join(", ")}`,
    );
}
if (lines.length === 0) console.log(`No record of the last ${days} days.`);
console.log(`Lines that could not be read: ${unread}.`);
if (refused.length > 0) console.log(`Files that could not be read: ${refused.join(", ")}.`);
if (capped.length > 0)
  console.log(`Full files, their day has no end in the record: ${capped.join(", ")}.`);
if (ahead.length > 0)
  console.log(
    `Dated after today and not read, each day of them holds one of the ${RECORD_DAYS} kept until removed: ${ahead.sort().join(", ")}.`,
  );
console.log(NOT_COUNTED);
