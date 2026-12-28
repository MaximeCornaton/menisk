// What Menisk costs a command that has the machine for itself: every command alone, each way in turn, on one machine.
//   bun bench/lone.ts --round 1 --root <root> --out <file>
import { execFileSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { alone, type Measure, type Prefix, requirePassing } from "./alone.ts";
import { PROJECTS } from "./projects.ts";

/** Milliseconds between two ways, for the machine to give back what the last one held. */
const REST = 15_000;

// It deletes the data of Menisk: never on the machine of a person.
if (!process.env.CI) throw new Error("the benchmark runs in CI only");

const { values } = parseArgs({
  options: {
    round: { type: "string", default: "1" },
    root: { type: "string", default: "" },
    out: { type: "string", default: "lone.json" },
  },
});
const { root, out } = values;
const round = Number(values.round);

/** `variants.sh` builds one program for each. */
const through = (program: string): Prefix => [join(root, program), "run", "--fresh", "--"];
const WAYS: readonly { name: string; prefix: Prefix }[] = [
  { name: "without", prefix: [] },
  { name: "Menisk", prefix: through("menisk") },
  { name: "free threads", prefix: through("menisk-threads") },
  { name: "no limit", prefix: through("menisk-free") },
  { name: "no limit, rare looks", prefix: through("menisk-free-looks") },
];

async function rest(): Promise<void> {
  rmSync(join(homedir(), ".menisk"), { recursive: true, force: true });
  execFileSync("sync");
  await Bun.sleep(REST);
}

const measures: (Measure & { way: string; round: number })[] = [];
/** Not counted: it fills the caches that every way then finds. */
requirePassing(await alone(root, PROJECTS));
for (let n = 0; n < WAYS.length; n++) {
  // Each way takes each place in the order once in five rounds.
  const way = WAYS[(n + round) % WAYS.length];
  if (!way) continue;
  await rest();
  console.log(`running: ${way.name}`);
  const measured = await alone(root, PROJECTS, way.prefix);
  measures.push(...measured.map((measure) => ({ ...measure, way: way.name, round })));
  writeFileSync(out, JSON.stringify(measures));
}
