// The tables of all repetitions: bun bench/report.ts <outcomes.json>...
import { readFileSync } from "node:fs";
import { verdicts } from "./claims.ts";
import { MENISK } from "./names.ts";
import { type Outcome, outcomesOf } from "./result.ts";
import { median } from "./stats.ts";

const all = process.argv.slice(2).flatMap((file) => outcomesOf(readFileSync(file, "utf8")));

const spread = (values: readonly number[], digits: number) =>
  `${median(values).toFixed(digits)} (${Math.min(...values).toFixed(digits)} to ${Math.max(...values).toFixed(digits)})`;

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

/** How many times longer than the reference, on the same jobs: the median over the repetitions. */
function against(runs: readonly Outcome[], all: readonly Outcome[]): string {
  const ratios = runs.flatMap((run) => {
    const reference = all.find((other) => other.contender === MENISK && other.round === run.round);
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
  "large: median s",
  "peak GiB",
  "swapped GiB",
  "OOM kills",
  "lost",
  "unfinished",
];

function table(outcomes: readonly Outcome[]): void {
  console.log(`| ${HEAD.join(" | ")} |`);
  console.log(`|${HEAD.map(() => "---").join("|")}|`);
  for (const contender of [...new Set(outcomes.map((outcome) => outcome.contender))].sort()) {
    const runs = outcomes.filter((outcome) => outcome.contender === contender);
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

for (const os of new Set(all.map((outcome) => outcome.os))) {
  const ofSystem = all.filter((outcome) => outcome.os === os);
  for (const name of new Set(ofSystem.map((outcome) => outcome.case))) {
    console.log(`\n### ${os}, ${name}\n`);
    table(ofSystem.filter((outcome) => outcome.case === name));
  }
  console.log(`\n### ${os}, claims\n\n| claim | case | pairs met | verdict |\n|---|---|---|---|`);
  for (const line of verdicts(ofSystem)) console.log(line);
}
