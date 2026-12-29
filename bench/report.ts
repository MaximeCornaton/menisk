// Every round and the claims judged on them: bun bench/report.ts <cell.json>...
import { readFileSync } from "node:fs";
import { judge, MEASURES, RIVALS } from "./claims.ts";
import { cellOf, type Outcome } from "./result.ts";

const PERCENT = 100;
const cells = process.argv.slice(2).map((file) => cellOf(readFileSync(file, "utf8")));
cells.sort((a, b) => a.round - b.round);

const HEAD = [
  "round",
  "contender, in the order run",
  "done",
  "all done, s",
  "small: median s",
  "small: worst s",
  "large: median s",
  "under warning %",
  "swapped out GiB",
  "ended by the system",
  "held first / most, GiB",
];

function row(o: Outcome): string {
  const done = o.commands.filter(({ ok }) => ok).length;
  return `| ${[
    o.round,
    o.contender,
    `${done} of ${done + o.unfinished}`,
    o.unfinished > 0 ? "not done" : o.total.toFixed(0),
    o.smallMedian.toFixed(1),
    o.smallWorst.toFixed(0),
    o.largeMedian.toFixed(0),
    (o.warningShare * PERCENT).toFixed(0),
    o.swappedOutGib.toFixed(2),
    o.killed,
    `${o.firstGib.toFixed(1)} / ${o.peakGib.toFixed(1)}`,
  ].join(" | ")} |`;
}

const line = (cellsOf: readonly string[]) => `| ${cellsOf.join(" | ")} |`;

for (const name of new Set(cells.map((cell) => cell.case))) {
  const same = cells.filter((cell) => cell.case === name);
  /** A void round counts for no claim. */
  const counted = same.flatMap((cell) => (cell.void === null ? cell.outcomes : []));
  console.log(`\n### ${name}\n\n${line(HEAD)}\n|${HEAD.map(() => "---").join("|")}|`);
  for (const cell of same.filter((c) => c.void === null)) {
    for (const outcome of cell.outcomes) console.log(row(outcome));
  }
  console.log(`\n### ${name}, claims\n`);
  console.log(
    "| balanced against | measure | better | same | worse | balanced / rival, median (range) | verdict |",
  );
  console.log("|---|---|---|---|---|---|---|");
  for (const rival of RIVALS) {
    for (const measure of MEASURES) {
      const j = judge(measure, rival, counted);
      const ratios = j.ratios
        ? `${j.ratios.median.toFixed(2)} (${j.ratios.least.toFixed(2)} to ${j.ratios.most.toFixed(2)})`
        : "";
      console.log(
        line([rival, j.measure, `${j.better}`, `${j.same}`, `${j.worse}`, ratios, j.verdict]),
      );
    }
  }
}

for (const cell of cells) {
  if (cell.void !== null) {
    console.log(`\nvoid: ${cell.os}, ${cell.case}, round ${cell.round}: ${cell.void}`);
  }
}
