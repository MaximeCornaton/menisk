// The tables of all repetitions: bun bench/report.ts <cell.json>...
import { readFileSync } from "node:fs";
import { verdicts } from "./claims.ts";
import { BALANCED } from "./names.ts";
import { cellOf, type Outcome } from "./result.ts";
import { median } from "./stats.ts";

const cells = process.argv.slice(2).map((file) => cellOf(readFileSync(file, "utf8")));
const all = cells.flatMap((cell) => cell.outcomes);
/** What a claim is judged on: a void round counts for none. */
const counted = cells.flatMap((cell) => (cell.void === null ? cell.outcomes : []));

const spread = (values: readonly number[], digits: number) =>
  `${median(values).toFixed(digits)} (${Math.min(...values).toFixed(digits)} to ${Math.max(...values).toFixed(digits)})`;

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

/** How many times longer than the reference, on the same jobs: the median over the repetitions. */
function against(runs: readonly Outcome[], all: readonly Outcome[]): string {
  const ratios = runs.flatMap((run) => {
    const reference = all.find(
      (other) => other.contender === BALANCED && other.round === run.round,
    );
    return reference ? [run.total / reference.total] : [];
  });
  return ratios.length > 0 ? `x${median(ratios).toFixed(2)}` : "";
}

const HEAD = [
  "contender",
  "runs",
  "all done, s",
  "total / balanced",
  "small: median s",
  "small: worst s",
  "large: median s",
  "peak GiB",
  "swapped out GiB",
  "swapped in GiB",
  "under warning %",
  "under critical %",
  "ended by the system",
  "lost",
  "unfinished",
];

const PERCENT = 100;

function table(outcomes: readonly Outcome[]): void {
  console.log(`| ${HEAD.join(" | ")} |`);
  console.log(`|${HEAD.map(() => "---").join("|")}|`);
  for (const contender of [...new Set(outcomes.map((outcome) => outcome.contender))].sort()) {
    const runs = outcomes.filter((outcome) => outcome.contender === contender);
    const of = (read: (run: Outcome) => number) => runs.map(read);
    console.log(
      `| ${[
        contender,
        runs.length,
        spread(
          of((run) => run.total),
          0,
        ),
        against(runs, outcomes),
        spread(
          of((run) => run.smallMedian),
          1,
        ),
        spread(
          of((run) => run.smallWorst),
          0,
        ),
        spread(
          of((run) => run.largeMedian),
          0,
        ),
        spread(
          of((run) => run.peakGib),
          1,
        ),
        spread(
          of((run) => run.swappedOutGib),
          1,
        ),
        spread(
          of((run) => run.swappedInGib),
          1,
        ),
        spread(
          of((run) => run.warningShare * PERCENT),
          0,
        ),
        spread(
          of((run) => run.criticalShare * PERCENT),
          0,
        ),
        sum(of((run) => run.killed)),
        sum(of((run) => run.lost)),
        sum(of((run) => run.unfinished)),
      ].join(" | ")} |`,
    );
  }
}

for (const name of new Set(all.map((outcome) => outcome.case))) {
  console.log(`\n### ${name}\n`);
  table(all.filter((outcome) => outcome.case === name));
  console.log(`\n### ${name}, claims\n\n| claim | pairs met | verdict |\n|---|---|---|`);
  for (const line of verdicts(counted.filter((outcome) => outcome.case === name))) {
    console.log(line);
  }
}

for (const cell of cells) {
  if (cell.void !== null) {
    console.log(`\nvoid: ${cell.os}, ${cell.case}, round ${cell.round}: ${cell.void}`);
  }
}
