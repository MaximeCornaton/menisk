// One repetition of one scenario: every contender on the same jobs, in an order the seed fixes.
//   bun bench/run.ts --scenario busy --seed 1 --job <program> --menisk <program> --out <file>
// `--memory` is the GiB the large jobs are sized from, when the machine is not what bounds them; `--named` is the
// title of the table of this run.
import { execFileSync } from "node:child_process";
import { mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { availableParallelism, tmpdir, totalmem } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { type Contender, gnuParallel, menisk, slots } from "./contenders.ts";
import { seeded, shuffled } from "./random.ts";
import { replay } from "./replay.ts";
import type { Outcome } from "./result.ts";
import { type Job, realJobs, SCENARIOS, syntheticJobs } from "./workload.ts";

const BYTES_PER_GIB = 1024 ** 3;
const REAL_COPIES = 6;
/** Milliseconds between two runs, for the machine to give back what the last one held. */
const SETTLE = 3000;
/** GB that the careless announcement says of every job. */
const CARELESS = 1;

const { values } = parseArgs({
  options: {
    scenario: { type: "string", default: "busy" },
    seed: { type: "string", default: "1" },
    job: { type: "string", default: "" },
    menisk: { type: "string", default: "" },
    out: { type: "string", default: "outcomes.json" },
    memory: { type: "string", default: String(totalmem() / BYTES_PER_GIB) },
    only: { type: "string" },
    named: { type: "string" },
  },
});
const seed = Number(values.seed);
const repository = resolve(import.meta.dirname, "..");

const isSynthetic = (name: string): name is keyof typeof SCENARIOS =>
  Object.hasOwn(SCENARIOS, name);

/** Worktrees of this repository, which share its history in Menisk as the worktrees of a person do. */
function copies(): string[] {
  const root = mkdtempSync(join(tmpdir(), "bench-copies-"));
  return Array.from({ length: REAL_COPIES }, (_, n) => {
    const folder = join(root, `copy-${n}`);
    execFileSync("git", ["-C", repository, "worktree", "add", "--detach", "-q", folder]);
    symlinkSync(join(repository, "node_modules"), join(folder, "node_modules"));
    return folder;
  });
}

function jobsOf(scenario: string): Job[] {
  if (scenario === "real") return realJobs(copies(), seed);
  if (!isSynthetic(scenario)) throw new Error(`no scenario ${scenario}`);
  return syntheticJobs(SCENARIOS[scenario], seed, {
    memoryGib: Number(values.memory),
    program: resolve(values.job),
    folder: repository,
  });
}

const cores = availableParallelism();
const program = values.menisk && resolve(values.menisk);
const contenders: Contender[] = [
  slots("nothing", Number.POSITIVE_INFINITY),
  slots("1 slot", 1),
  slots("2 slots", 2),
  slots("3 slots", 3),
  slots(`${cores} slots (cores)`, cores),
  gnuParallel(),
  menisk("Menisk", program, { learned: true }),
  menisk("Menisk, first run", program, { learned: false }),
  menisk("Menisk, told 1 GB", program, { learned: false, announced: CARELESS }),
];
const asked = values.only?.split(",");
const jobs = jobsOf(values.scenario);
const outcomes: Outcome[] = [];
for (const contender of shuffled(contenders, seeded(seed))) {
  if (asked && !asked.includes(contender.name)) continue;
  // Said before it starts: a machine that dies names what it was running.
  console.log(`running: ${contender.name}`);
  const start = await contender.open(jobs);
  await Bun.sleep(SETTLE);
  const measured = await replay(jobs, start);
  const outcome = {
    scenario: values.named ?? values.scenario,
    contender: contender.name,
    seed,
    ...measured,
  };
  console.log(JSON.stringify(outcome));
  outcomes.push(outcome);
  writeFileSync(values.out, JSON.stringify(outcomes));
}
