// Runs every command alone, as an agent would in its copy: bun bench/alone.ts --root <root> [--only <project>]
// A command that does not pass alone voids a run: it would be counted against every contender.
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { copyOf, removeCopies } from "./copies.ts";
import { launch } from "./launch.ts";
import { type Command, PROJECTS, type Project, projectNamed } from "./projects.ts";
import { watch } from "./sensors.ts";

const COMMAND_LIMIT = 20 * 60_000;
const LOG_TAIL = 4000;

export interface Measure {
  project: string;
  command: string;
  ok: boolean;
  seconds: number;
  /** GiB the machine holds more at its peak than before the command. */
  peakGib: number;
}

/** What stands in front of each command: nothing, or Menisk. */
export type Prefix = readonly string[];

export async function alone(
  root: string,
  projects: readonly Project[],
  prefix: Prefix = [],
): Promise<Measure[]> {
  mkdirSync(join(root, "logs"), { recursive: true });
  const measures: Measure[] = [];
  for (const project of projects) {
    const folder = copyOf(root, project, 0);
    for (const command of project.commands)
      measures.push(await one(root, project, command, folder, prefix));
  }
  removeCopies(root, projects);
  return measures;
}

async function one(
  root: string,
  project: Project,
  command: Command,
  folder: string,
  prefix: Prefix,
) {
  const log = join(root, "logs", "alone.log");
  const stopWatching = watch();
  const began = performance.now();
  const { ok } = await launch(
    { command: [...prefix, ...command.argv], folder, env: { ...process.env, ...project.env }, log },
    AbortSignal.timeout(COMMAND_LIMIT),
  );
  const seconds = (performance.now() - began) / 1000;
  const { peakGib, firstGib } = stopWatching();
  const measure = {
    project: project.name,
    command: command.name,
    ok,
    seconds,
    peakGib: peakGib - firstGib,
  };
  console.log(JSON.stringify(measure));
  if (!ok) console.log(readFileSync(log, "utf8").slice(-LOG_TAIL));
  return measure;
}

export function requirePassing(measures: readonly Measure[]): void {
  const failed = measures.filter(({ ok }) => !ok);
  if (failed.length === 0) return;
  const named = failed.map(({ project, command }) => `${project} ${command}`).join(", ");
  throw new Error(`void: fails alone: ${named}`);
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: { root: { type: "string", default: "" }, only: { type: "string" } },
  });
  const projects = values.only ? [projectNamed(values.only)] : PROJECTS;
  requirePassing(await alone(values.root, projects));
}
