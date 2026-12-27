// The tables of all repetitions: bun bench/report.ts <outcomes.json>...
import { readFileSync } from "node:fs";
import { type Outcome, outcomesOf } from "./result.ts";
import { median } from "./stats.ts";

/** The contender every other is compared with, repetition by repetition. */
const REFERENCE = "Menisk";

const outcomes = process.argv.slice(2).flatMap((file) => outcomesOf(readFileSync(file, "utf8")));

const spread = (values: readonly number[], digits: number) =>
  `${median(values).toFixed(digits)} (${Math.min(...values).toFixed(digits)} to ${Math.max(...values).toFixed(digits)})`;

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

/** How many times longer than the reference, on the same jobs: the median over the repetitions. */
function against(runs: readonly Outcome[], all: readonly Outcome[]): string {
  const ratios = runs.flatMap((run) => {
    const reference = all.find((other) => other.contender === REFERENCE && other.seed === run.seed);
    return reference ? [run.total / reference.total] : [];
  });
  return ratios.length > 0 ? `x${median(ratios).toFixed(2)}` : "";
}

const HEAD = [
  "contender",
  "runs",
  "all done, s",
  "total / Menisk",
  "small: median s",
  "small: worst s",
  "peak GiB",
  "swapped GiB",
  "OOM kills",
  "lost",
  "unfinished",
];

for (const scenario of new Set(outcomes.map((outcome) => outcome.scenario))) {
  const all = outcomes.filter((outcome) => outcome.scenario === scenario);
  console.log(`\n### ${scenario}\n`);
  console.log(`| ${HEAD.join(" | ")} |`);
  console.log(`|${HEAD.map(() => "---").join("|")}|`);
  for (const contender of [...new Set(all.map((outcome) => outcome.contender))].sort()) {
    const runs = all.filter((outcome) => outcome.contender === contender);
    const of = (read: (run: Outcome) => number) => runs.map(read);
    const kills = runs.flatMap((run) => (run.oomKills === null ? [] : [run.oomKills]));
    console.log(
      `| ${[
        contender,
        runs.length,
        spread(
          of((run) => run.total),
          0,
        ),
        against(runs, all),
        spread(
          of((run) => run.smallMedian),
          1,
        ),
        spread(
          of((run) => run.smallWorst),
          0,
        ),
        spread(
          of((run) => run.peakGib),
          1,
        ),
        spread(
          of((run) => run.swappedGib),
          1,
        ),
        kills.length > 0 ? sum(kills) : "not counted",
        sum(of((run) => run.lost)),
        sum(of((run) => run.unfinished)),
      ].join(" | ")} |`,
    );
  }
}
