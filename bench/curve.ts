// The lines that judge the measure of the slowdown, written on 31 December 2026 before any run, never changed after one.
//
// Times slower: wall time of a run over the geometric mean of the two runs alone of the same command in the same job;
// for k copies, the median of the k. A run given up counts as at least its limit. A command whose two runs alone differ
// by more than 25 % is told so. Every figure is a median over the rounds, with its lowest and highest.
// GB wanted: what the machine holds at rest, plus the GiB the neighbour holds, plus k times the peak of the command
// alone; over the 7 GiB of the machine. Bins: up to 0.8, 1.0, 1.2, 1.4, 1.6, 1.8, and above. Two curves: memory alone
// (the neighbour) and both (the copies).
// Memory costs little: at 1.5 or less, the median of memory alone is at most 1.25 times. The bend is the first bin whose
// median is 1.25 or more and stays so above. Memory costs much: a bin at 2 or less with a median of 2 or more.
// Throughput: k copies give k times alone over the time until all k are done. One more command pays when that is at
// least 5 % more than with one fewer in 5 rounds of 6, loses when 5 % less in 5 of 6, else is not shown.
// Replay of the real days with the measured curve: a plain limit of N heavy commands does as well as Menisk when its
// total delay is at most 1.10 times Menisk's, both with recorded arrivals and with each command waiting for the last.
// Menisk wins when the delay of every limit (2, 3, 4) is at least 1.25 times its own in both. Else not shown.
//
// bun bench/curve.ts <folder of results> [curve.json]: every runs.jsonl below the folder, judged by those lines.
import { readFileSync, writeFileSync } from "node:fs";
import { isList, isObject, parseJson } from "../src/domain/json.ts";
import type { Measured } from "./slowdown-plan.ts";
import { median } from "./stats.ts";

const BINS = [0.8, 1.0, 1.2, 1.4, 1.6, 1.8, Number.POSITIVE_INFINITY];
const ALONE_SPREAD = 1.25;
const LITTLE_UP_TO = 1.5;
const LITTLE_AT_MOST = 1.25;
const BEND_FROM = 1.25;
const MUCH_UP_TO = 2;
const MUCH_FROM = 2;
/** One more command pays, or loses, when the throughput moves by this much in this share of the rounds. */
const THROUGHPUT_STEP = 0.05;
const ROUNDS_ASKED = 6;
const ROUNDS_ONE_WAY = 5;

/** One point of one command in one round, beside what the same command did alone in the same job. */
interface Judged {
  round: number;
  name: string;
  copies: number;
  heldGib: number;
  /** GB wanted over GB of the machine. */
  wanted: number;
  /** Times slower: the median of the copies. NaN when every run was lost. */
  slower: number;
  /** The same of the processor time. */
  processor: number;
  throughput: number;
  givenUp: number;
  lost: number;
  swappedOutGib: number;
  warningShare: number;
}

const geometricMean = (values: readonly number[]) =>
  Math.exp(values.reduce((sum, value) => sum + Math.log(value), 0) / values.length);
const mean = (values: readonly number[]) => values.reduce((a, b) => a + b, 0) / values.length;
const isAlone = ({ copies, heldGib }: { copies: number; heldGib: number }) =>
  copies === 1 && heldGib === 0;

const isMachine = (line: unknown): line is { machine: { totalGib: number } } =>
  isObject(line) && isObject(line.machine) && typeof line.machine.totalGib === "number";
const isMeasured = (line: unknown): line is Measured => isObject(line) && isList(line.runs);

function read(folder: string): { totalGib: number; measured: Measured[]; notes: string[] } {
  const measured: Measured[] = [];
  const notes: string[] = [];
  const totals = new Set<number>();
  for (const file of new Bun.Glob("**/runs.jsonl").scanSync({ cwd: folder, absolute: true })) {
    for (const text of readFileSync(file, "utf8").split("\n").filter(Boolean)) {
      const line = parseJson(text);
      if (isMachine(line)) totals.add(line.machine.totalGib);
      else if (isMeasured(line)) measured.push(line);
      else notes.push(text);
    }
  }
  const [totalGib, ...others] = totals;
  if (totalGib === undefined || others.length > 0) throw new Error("not one size of machine");
  return { totalGib, measured, notes };
}

/** The points of one command in one job, judged against its runs alone. */
function judge(points: readonly Measured[], totalGib: number, notes: string[]): Judged[] {
  const alone = points.filter((point) => !point.warmup && isAlone(point));
  const runsAlone = alone.flatMap(({ runs }) => runs).filter(({ ok }) => ok);
  const first = points[0];
  if (!first) return [];
  const name = `${first.project} ${first.command}`;
  if (runsAlone.length === 0) {
    notes.push(`round ${first.round}, ${name}: no run alone, the command is left out`);
    return [];
  }
  const seconds = runsAlone.map((run) => run.seconds);
  if (runsAlone.length < 2) notes.push(`round ${first.round}, ${name}: one run alone only`);
  else if (Math.max(...seconds) > ALONE_SPREAD * Math.min(...seconds)) {
    const said = seconds.map((s) => s.toFixed(0)).join(" and ");
    notes.push(`round ${first.round}, ${name}: the runs alone differ, ${said} s`);
  }
  const base = geometricMean(seconds);
  const peak = mean(runsAlone.map((run) => run.peakGib));
  const processorBase = mean(runsAlone.flatMap(({ cpu }) => (cpu ? [cpu.user + cpu.system] : [])));
  return points
    .filter((point) => !point.warmup && !isAlone(point))
    .map((point) => {
      const counted = point.runs.filter((run) => run.ok || run.givenUp);
      return {
        ...{ round: point.round, name, copies: point.copies, heldGib: point.heldGib },
        wanted: (point.restGib + point.heldGib + point.copies * peak) / totalGib,
        slower: median(
          counted.map(
            (run) => (run.givenUp ? Math.max(run.seconds, point.limit) : run.seconds) / base,
          ),
        ),
        processor: median(
          counted.flatMap(({ cpu }) => (cpu ? [(cpu.user + cpu.system) / processorBase] : [])),
        ),
        throughput: (point.copies * base) / point.makespan,
        givenUp: point.runs.filter((run) => run.givenUp).length,
        lost: point.runs.length - counted.length,
        swappedOutGib: point.swappedOutGib,
        warningShare: point.warningShare,
      };
    });
}

/** A figure as the lines ask it: the median over the rounds of each round's median, with its ends. */
function overRounds(points: readonly Judged[], of: (point: Judged) => number) {
  const byRound = Object.values(Object.groupBy(points, ({ round }) => round)).flatMap((inRound) => {
    const values = (inRound ?? []).map(of).filter(Number.isFinite);
    return values.length > 0 ? [median(values)] : [];
  });
  return { median: median(byRound), low: Math.min(...byRound), high: Math.max(...byRound) };
}

const binOf = (wanted: number) => BINS.findIndex((top) => wanted <= top);
const binName = (bin: number) =>
  bin === BINS.length - 1 ? `above ${BINS[bin - 1]}` : `up to ${BINS[bin]}`;

const figure = ({ median: middle, low, high }: ReturnType<typeof overRounds>) =>
  Number.isFinite(middle)
    ? `${middle.toFixed(2)} (${low.toFixed(2)} to ${high.toFixed(2)})`
    : "none";

function curveOf(points: readonly Judged[]) {
  return BINS.flatMap((_, bin) => {
    const held = points.filter(({ wanted }) => binOf(wanted) === bin);
    if (held.length === 0) return [];
    return [
      {
        bin,
        points: held.length,
        rounds: new Set(held.map(({ round }) => round)).size,
        wanted: median(held.map(({ wanted }) => wanted)),
        slower: overRounds(held, ({ slower }) => slower),
        processor: overRounds(held, ({ processor }) => processor),
        swappedOutGib: overRounds(held, ({ swappedOutGib }) => swappedOutGib),
        warningShare: overRounds(held, ({ warningShare }) => warningShare),
        givenUp: held.reduce((sum, { givenUp }) => sum + givenUp, 0),
        lost: held.reduce((sum, { lost }) => sum + lost, 0),
      },
    ];
  });
}

const table = (head: readonly string[], rows: readonly (readonly (string | number)[])[]) =>
  [head, head.map(() => "---"), ...rows].map((row) => `| ${row.join(" | ")} |`).join("\n");

function throughputVerdict(ratios: readonly number[]): string {
  if (ratios.length < ROUNDS_ASKED) return "not shown (too few rounds)";
  const enough = (ratios.length * ROUNDS_ONE_WAY) / ROUNDS_ASKED;
  if (ratios.filter((r) => r >= 1 + THROUGHPUT_STEP).length >= enough) return "pays";
  if (ratios.filter((r) => r <= 1 - THROUGHPUT_STEP).length >= enough) return "loses";
  return "not shown";
}

/** For each command and k: the throughput of k copies, and whether the k-th one gained over k - 1. */
function throughputRows(points: readonly Judged[]) {
  const copies = points.filter((point) => point.heldGib === 0);
  return Object.entries(Object.groupBy(copies, ({ name }) => name)).flatMap(([name, held = []]) =>
    [...new Set(held.map((point) => point.copies))].sort().map((k) => {
      const at = held.filter((point) => point.copies === k);
      const ratios = at.flatMap((point) => {
        const fewer =
          k === 2
            ? 1
            : held.find((other) => other.round === point.round && other.copies === k - 1)
                ?.throughput;
        return fewer === undefined ? [] : [point.throughput / fewer];
      });
      return [
        name,
        k,
        figure(overRounds(at, ({ throughput }) => throughput)),
        figure(overRounds(at, ({ slower }) => slower)),
        median(at.map(({ wanted }) => wanted)).toFixed(2),
        throughputVerdict(ratios),
      ];
    }),
  );
}

function report(folder: string, curveFile: string | undefined): void {
  const { totalGib, measured, notes } = read(folder);
  const jobs = Object.values(
    Object.groupBy(measured, (point) => `${point.round} ${point.project} ${point.command}`),
  );
  const points = jobs.flatMap((job) => judge(job ?? [], totalGib, notes));
  const curves = {
    "memory alone": points.filter((point) => point.copies === 1),
    both: points.filter((point) => point.copies > 1),
  };
  const rounds = new Set(points.map(({ round }) => round)).size;
  console.log(`Machine ${totalGib.toFixed(1)} GiB, ${rounds} rounds, ${points.length} points.\n`);
  for (const [name, held] of Object.entries(curves)) {
    console.log(`### ${name}\n`);
    console.log(
      table(
        [
          "GB wanted / GB",
          "median at",
          "points",
          "rounds",
          "times slower",
          "processor time",
          "swapped out GiB",
          "warning share",
          "given up",
          "lost",
        ],
        curveOf(held).map((row) => [
          binName(row.bin),
          row.wanted.toFixed(2),
          row.points,
          row.rounds,
          figure(row.slower),
          figure(row.processor),
          figure(row.swappedOutGib),
          figure(row.warningShare),
          row.givenUp,
          row.lost,
        ]),
      ),
    );
    console.log();
  }
  const memory = curveOf(curves["memory alone"]);
  const little = overRounds(
    curves["memory alone"].filter(({ wanted }) => wanted <= LITTLE_UP_TO),
    ({ slower }) => slower,
  );
  const bend = memory.find((_, at) =>
    memory.slice(at).every((row) => row.slower.median >= BEND_FROM),
  );
  const much = memory.filter(
    (row) => (BINS[row.bin] ?? Number.NaN) <= MUCH_UP_TO && row.slower.median >= MUCH_FROM,
  );
  console.log(
    `Memory costs little (at ${LITTLE_UP_TO} or less, at most ${LITTLE_AT_MOST}): ${little.median <= LITTLE_AT_MOST ? "yes" : "no"}, ${figure(little)}.`,
  );
  console.log(`Bend: ${bend ? binName(bend.bin) : "none"}.`);
  console.log(
    `Memory costs much (a bin at ${MUCH_UP_TO} or less, ${MUCH_FROM} times or more): ${much.length > 0 ? `yes, ${much.map(({ bin }) => binName(bin)).join(", ")}` : "no"}.\n`,
  );
  console.log("### Each point\n");
  console.log(
    table(
      ["command", "copies", "neighbour GiB", "GB wanted / GB", "times slower", "processor time"],
      Object.values(
        Object.groupBy(points, ({ name, copies, heldGib }) => `${name} ${copies} ${heldGib}`),
      ).flatMap((held = []) => {
        const [first] = held;
        return first
          ? [
              [
                first.name,
                first.copies,
                first.heldGib,
                median(held.map(({ wanted }) => wanted)).toFixed(2),
                figure(overRounds(held, ({ slower }) => slower)),
                figure(overRounds(held, ({ processor }) => processor)),
              ],
            ]
          : [];
      }),
    ),
  );
  console.log("\n### Throughput, over 1/t(1)\n");
  console.log(
    table(
      ["command", "k", "k / t(k)", "times slower", "GB wanted / GB", "the k-th one"],
      throughputRows(points),
    ),
  );
  console.log("\n### Said\n");
  for (const note of notes) console.log(`- ${note}`);
  if (curveFile) {
    const points = Object.fromEntries(
      Object.entries(curves).map(([name, held]) => [
        name,
        curveOf(held).map(({ wanted, slower }) => [wanted, slower.median]),
      ]),
    );
    writeFileSync(curveFile, JSON.stringify(points));
  }
}

const [folder, curveFile] = process.argv.slice(2);
if (!folder) throw new Error("bun bench/curve.ts <folder of results> [curve.json]");
report(folder, curveFile);
