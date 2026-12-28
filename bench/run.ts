// One round: every contender on the same agents, on one machine, one after the other.
//   bun bench/run.ts --round 1 --seed 1 --root <root> --out <file>
// The odd rounds take the contenders in the order the seed fixes, the even ones in the reverse of it.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, readdirSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { agentsOf } from "./agents.ts";
import { alone, requirePassing } from "./alone.ts";
import { type Contender, menisk, slots } from "./contenders.ts";
import { copyOf, folderOf, removeCopies } from "./copies.ts";
import { MENISK, NOTHING, slotsName } from "./names.ts";
import { PROJECTS, projectNamed } from "./projects.ts";
import { seeded, shuffled } from "./random.ts";
import { replay, type ToLaunch } from "./replay.ts";
import { type Cell, writeCell } from "./result.ts";

/** What fixes the order of the contenders, the same in every round. */
const ORDER_SEED = 1;
/** Milliseconds between two runs, for the machine to give back what the last one held. */
const REST = 30_000;

// It deletes the data of Menisk between contenders: never on the machine of a person.
if (!process.env.CI) throw new Error("the benchmark runs in CI only");

const { values } = parseArgs({
  options: {
    case: { type: "string", default: "limits" },
    round: { type: "string", default: "1" },
    seed: { type: "string", default: "1" },
    agents: { type: "string", default: "5" },
    projects: { type: "string", default: PROJECTS.map(({ name }) => name).join(",") },
    root: { type: "string", default: "" },
    out: { type: "string", default: "outcomes.json" },
  },
});
const { root, out } = values;
const round = Number(values.round);
const seed = Number(values.seed);
const projects = values.projects.split(",").map(projectNamed);
const agents = agentsOf(projects, Number(values.agents), seed);

/** The state every contender starts from: fresh copies, no cache of a run before, a rested machine. */
async function reset(): Promise<void> {
  removeCopies(root, projects);
  for (const agent of agents) copyOf(root, agent.project, agent.number);
  for (const entry of readdirSync(tmpdir())) {
    if (entry.startsWith("jest_")) rmSync(join(tmpdir(), entry), { recursive: true, force: true });
  }
  if (process.platform === "linux") {
    execFileSync("sudo", ["sh", "-c", "sync; echo 3 > /proc/sys/vm/drop_caches"]);
  }
  await Bun.sleep(REST);
}

const logs = join(root, "logs");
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
const contenders: Contender[] = [
  slots(NOTHING, Number.POSITIVE_INFINITY),
  slots(slotsName(2), 2),
  slots(slotsName(3), 3),
  menisk("0.13.1", join(root, "menisk-release"), { learned: true }),
  menisk(MENISK, join(root, "menisk"), { learned: true }),
  menisk("first correction", join(root, "menisk-first"), { learned: true }),
];
/** What Menisk wrote of a run: when each command started, and the pressure it saw then. */
function keepQueue(contender: string): void {
  const queue = join(homedir(), ".menisk", "queue.db");
  if (existsSync(queue)) copyFileSync(queue, `${out}.${contender.replaceAll(/\W+/g, "-")}.db`);
}

/** Void until every contender has run: a job that dies or is ended leaves this on the disk. */
const cell: Cell = {
  os: process.platform,
  case: values.case,
  round,
  void: "the round did not finish",
  outcomes: [],
};

async function measure(): Promise<void> {
  requirePassing(await alone(root, projects));
  const ordered = shuffled(contenders, seeded(ORDER_SEED));
  if (round % 2 === 0) ordered.reverse();
  for (const contender of ordered) {
    if (contender.teach) {
      await reset();
      await contender.teach(distinct);
    }
    await reset();
    // Said before it starts: a machine that dies names what it was running.
    console.log(`running: ${contender.name}`);
    const measured = await replay(agents, toLaunch, contender.start(), logs);
    const which = { os: cell.os, case: cell.case, round };
    const outcome = { contender: contender.name, ...which, ...measured };
    console.log(JSON.stringify({ ...outcome, commands: undefined }));
    keepQueue(contender.name);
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
