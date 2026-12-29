// One round: every contender on the same agents, on one machine, one after the other.
//   bun bench/run.ts --round 1 --seed 1 --agents 5 --root <root> --taught <folder> --out <file>
//   bun bench/run.ts --teach --root <root> --taught <folder> --out <file>   measures each command once, for the rounds
// Each odd round draws the order of the contenders, and the even round after it takes the reverse.
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { readPressure } from "../src/adapters/machine.ts";
import { agentsOf } from "./agents.ts";
import { type Contender, menisk, recall, slots, teach } from "./contenders.ts";
import { copyOf, folderOf, removeCopies } from "./copies.ts";
import { BALANCED, FULL, NOTHING, TWO_AT_ONCE } from "./names.ts";
import { PROJECTS, projectNamed } from "./projects.ts";
import { seeded, shuffled } from "./random.ts";
import { replay, type ToLaunch } from "./replay.ts";
import { type Cell, writeCell } from "./result.ts";
import { forgetCaches, read } from "./sensors.ts";

/** Milliseconds between two runs, for the machine to give back what the last one held. */
const REST = 30_000;
/** Milliseconds more a run waits, at most, for the pressure of the one before to end. */
const SETTLE_LIMIT = 3 * 60_000;
const SETTLE_LOOK = 2000;

// It deletes the data of Menisk between contenders: never on the machine of a person.
if (!process.env.CI) throw new Error("the benchmark runs in CI only");

const { values } = parseArgs({
  options: {
    round: { type: "string", default: "1" },
    seed: { type: "string", default: "1" },
    agents: { type: "string", default: "5" },
    projects: { type: "string", default: PROJECTS.map(({ name }) => name).join(",") },
    root: { type: "string", default: "" },
    taught: { type: "string", default: "" },
    teach: { type: "boolean", default: false },
    contenders: { type: "string", default: "nothing" },
    out: { type: "string", default: "outcomes.json" },
  },
});
const { root, out, taught } = values;
const round = Number(values.round);
const seed = Number(values.seed);
const projects = values.projects.split(",").map(projectNamed);
const agents = agentsOf(projects, Number(values.agents), seed);
const program = join(root, "menisk");

/** The state every contender starts from: fresh copies, no cache of a run before, a rested machine. */
async function reset(): Promise<void> {
  const began = performance.now();
  removeCopies(root, projects);
  for (const agent of agents) copyOf(root, agent.project, agent.number);
  for (const entry of readdirSync(tmpdir())) {
    if (entry.startsWith("jest_")) rmSync(join(tmpdir(), entry), { recursive: true, force: true });
  }
  console.log(`copies made in ${((performance.now() - began) / 1000).toFixed(0)} s`);
  forgetCaches();
  await Bun.sleep(REST);
  const until = performance.now() + SETTLE_LIMIT;
  while (readPressure() !== "normal" && performance.now() < until) await Bun.sleep(SETTLE_LOOK);
  console.log(`at rest: ${readPressure()}, ${read().usedGib.toFixed(1)} GiB held`);
}

const logs = join(root, "logs");
mkdirSync(logs, { recursive: true });
const toLaunch: ToLaunch = (agent, step, log) => ({
  command: step.command.argv,
  folder: folderOf(root, agent.project, agent.number),
  env: { ...process.env, ...agent.project.env },
  log,
});
/** Each command of each project once: copies share their history, so it is taught once whichever agent asks it. */
const distinct = [
  ...new Map(
    agents.flatMap((agent) =>
      agent.steps.map((step) => [
        `${agent.project.name} ${step.command.name}`,
        toLaunch(agent, step, join(logs, "teach.log")),
      ]),
    ),
  ).values(),
];
const known: Contender[] = [
  slots(NOTHING, Number.POSITIVE_INFINITY),
  slots(TWO_AT_ONCE, 2),
  menisk(BALANCED, program, taught),
  menisk(FULL, program, taught),
];
/** Those of this job: a claim is judged on contenders that ran on one machine. */
const contenders = values.contenders.split(",").map((name) => {
  const found = known.find((contender) => contender.name === name);
  if (!found) throw new Error(`no contender ${name}`);
  return found;
});
/** What Menisk wrote of a run: when each command started, and the pressure it saw then. */
function keepQueue({ name, queue }: Contender): void {
  if (queue && existsSync(queue)) copyFileSync(queue, `${out}.${name}.db`);
}

/** Void until every contender has run: a job that dies or is ended leaves this on the disk. */
const cell: Cell = {
  os: process.platform,
  case: `agents-${values.agents} ${values.contenders}`,
  round,
  void: "the round did not finish",
  outcomes: [],
};

async function measure(): Promise<void> {
  await reset();
  if (values.teach) return teach(program, distinct, taught);
  recall(program, distinct, taught);
  const drawn = shuffled(contenders, seeded(Math.ceil(round / 2)));
  if (round % 2 === 0) drawn.reverse();
  for (const contender of drawn) {
    await reset();
    // Said before it starts: a machine that dies names what it was running.
    console.log(`running: ${contender.name}`);
    const measured = await replay(agents, toLaunch, contender.start(), logs);
    const which = { os: cell.os, case: cell.case, round };
    const outcome = { contender: contender.name, ...which, ...measured };
    console.log(JSON.stringify({ ...outcome, commands: undefined }));
    keepQueue(contender);
    cell.outcomes.push(outcome);
    writeCell(out, cell);
  }
}

writeCell(out, cell);
try {
  await measure();
  cell.void = null;
} catch (error) {
  cell.void = error instanceof Error ? error.message : String(error);
  console.log(cell.void);
}
writeCell(out, cell);
