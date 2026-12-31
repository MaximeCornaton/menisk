// One round of the measure of the slowdown, on one machine: bun bench/slowdown.ts --round 1 --root <root> --out <folder>
// It writes runs.jsonl, one line for each point of each command, and timeline.jsonl, the memory second by second.
// The lines that judge the figures are in curve.ts.
import { appendFileSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir, totalmem } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { readPressure } from "../src/adapters/machine.ts";
import { memoryBelow, processes } from "../src/adapters/processes.ts";
import { copyOf } from "./copies.ts";
import { launch } from "./launch.ts";
import { projectNamed } from "./projects.ts";
import { forgetCaches, read, type Sample, watch } from "./sensors.ts";
import { commandsOf, type Measured, MOST_COPIES, type Point, pointsOf } from "./slowdown-plan.ts";

/** How often the neighbour reads each of its pages. */
const SWEEP_SECONDS = 10;
const HOLD_LIMIT_SECONDS = 3600;
const REST = 10_000;
const SETTLE_LIMIT = 2 * 60_000;
const SETTLE_LOOK = 2000;
/** A run is given up after this many times the warm-up of its command, within these bounds. */
const LIMIT_FACTOR = 8;
const LIMIT_LEAST = 4 * 60_000;
const LIMIT_MOST = 15 * 60_000;
/** No point starts after this: the job has an end, and what is left is said. */
const MEASURE_LIMIT = 95 * 60_000;
const LOG_TAIL = 2000;
const TIMELINE_EVERY = 1000;
const BYTES_PER_GIB = 1024 ** 3;

if (!process.env.CI) throw new Error("the measure runs in CI only");

const { values } = parseArgs({
  options: {
    round: { type: "string", default: "1" },
    root: { type: "string", default: "" },
    out: { type: "string", default: "." },
  },
});
const { root, out } = values;
const round = Number(values.round);
mkdirSync(join(root, "logs"), { recursive: true });
mkdirSync(out, { recursive: true });
const write = (file: string, value: object) =>
  appendFileSync(join(out, file), `${JSON.stringify(value)}\n`);

type Command = { project: string; command: string; folders: string[] };

/** The processor time of a command and of all it waited for, as `/usr/bin/time` wrote it; null when it did not. */
function processorTime(file: string): { user: number; system: number } | null {
  const found = /([\d.]+) real\s+([\d.]+) user\s+([\d.]+) sys/.exec(readOrEmpty(file));
  return found ? { user: Number(found[2]), system: Number(found[3]) } : null;
}

function readOrEmpty(file: string): string {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

/** Every run starts from the same state: no file of the last one in memory, no cache of its tests, the machine at rest. */
async function rest(): Promise<number> {
  for (const entry of readdirSync(tmpdir())) {
    if (entry.startsWith("jest_")) rmSync(join(tmpdir(), entry), { recursive: true, force: true });
  }
  forgetCaches();
  await Bun.sleep(REST);
  const until = performance.now() + SETTLE_LIMIT;
  while (readPressure() !== "normal" && performance.now() < until) await Bun.sleep(SETTLE_LOOK);
  return read().usedGib;
}

/** The neighbour, once all it holds is there; `end` gives the processor time it took since. */
async function neighbour(gib: number) {
  if (gib === 0) return { end: async () => 0 };
  const child = Bun.spawn(
    [process.execPath, "bench/load.ts", `${gib}`, `${HOLD_LIMIT_SECONDS}`, `${SWEEP_SECONDS}`],
    { stdout: "pipe", stderr: "inherit" },
  );
  const reader = child.stdout.getReader();
  const decoder = new TextDecoder();
  let said = "";
  while (!said.includes("holding")) {
    const { value, done } = await reader.read();
    if (done) throw new Error(`the neighbour of ${gib} GiB ended before holding it`);
    said += decoder.decode(value);
  }
  return {
    end: async (): Promise<number> => {
      child.kill("SIGTERM");
      for (let next = await reader.read(); !next.done; next = await reader.read()) {
        said += decoder.decode(next.value);
      }
      await child.exited;
      const cpu = /"cpuSeconds":([\d.]+)/.exec(said)?.[1];
      if (cpu === undefined) throw new Error(`the neighbour of ${gib} GiB did not last`);
      return Number(cpu);
    },
  };
}

/** Runs the copies of one command at once, and says what each did and what they did to the machine. */
async function measure(command: Command, point: Point, limit: number) {
  const project = projectNamed(command.project);
  const asked = project.commands.find(({ name }) => name === command.command);
  if (!asked) throw new Error(`no command ${command.command} in ${command.project}`);
  const restGib = await rest();
  const beside = await neighbour(point.heldGib);
  const pids: (number | undefined)[] = [];
  const peaks: number[] = Array.from({ length: point.copies }, () => 0);
  let together = 0;
  let written = -TIMELINE_EVERY;
  const sample = ({ at, pressure, reading }: Sample) => {
    const listed = processes();
    const held = peaks.map((_, n) => {
      const pid = pids[n];
      return pid === undefined ? 0 : memoryBelow(listed, [pid]).gb;
    });
    held.forEach((gb, n) => {
      peaks[n] = Math.max(peaks[n] ?? 0, gb);
    });
    const all = held.reduce((sum, gb) => sum + gb, 0);
    together = Math.max(together, all);
    if (at - written < TIMELINE_EVERY) return;
    written = at;
    const { usedGib, swappedInGib, swappedOutGib, paging } = reading;
    write("timeline.jsonl", {
      ...{ round, project: command.project, command: command.command, ...point },
      ...{ at: Math.round(at), pressure, commandsGib: all, usedGib, swappedInGib, swappedOutGib },
      ...paging,
    });
  };
  const stopWatching = watch(sample);
  const began = performance.now();
  const runs = await Promise.all(
    peaks.map(async (_, n) => {
      const folder = command.folders[n];
      if (folder === undefined) throw new Error(`no copy ${n}`);
      const log = join(root, "logs", `${n}.log`);
      const timed = join(root, "logs", `${n}.time`);
      rmSync(timed, { force: true });
      const stop = AbortSignal.timeout(limit);
      const { ok, code, killed } = await launch(
        {
          command: ["/usr/bin/time", "-l", "-o", timed, ...asked.argv],
          folder,
          env: { ...process.env, ...project.env },
          log,
          started: (pid) => {
            pids[n] = pid;
          },
        },
        stop,
      );
      const seconds = (performance.now() - began) / 1000;
      endGroup(pids[n]);
      pids[n] = undefined;
      if (!ok && !stop.aborted) console.log(readFileSync(log, "utf8").slice(-LOG_TAIL));
      return { seconds, ok, code, killed, givenUp: stop.aborted, cpu: processorTime(timed) };
    }),
  );
  const makespan = (performance.now() - began) / 1000;
  const machine = stopWatching();
  const neighbourCpu = await beside.end();
  return {
    ...{ round, project: command.project, command: command.command, ...point },
    ...{ restGib, makespan, limit: limit / 1000, neighbourCpu, together },
    runs: runs.map((run, n) => ({ ...run, peakGib: peaks[n] ?? 0 })),
    ...machine,
  } satisfies Omit<Measured, "warmup">;
}

/** Whatever a command left behind ends with its run. */
function endGroup(pid: number | undefined): void {
  if (pid === undefined) return;
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    // The whole group has ended.
  }
}

write("runs.jsonl", { machine: { round, totalGib: totalmem() / BYTES_PER_GIB } });
const began = performance.now();
for (const named of commandsOf(round)) {
  const project = projectNamed(named.project);
  // Fresh copies for each command: what a build leaves in one is not there for the next.
  const folders = Array.from({ length: MOST_COPIES }, (_, n) =>
    copyOf(join(root, `${named.project}-${named.command}`), project, n),
  ).map(String);
  const command = { ...named, folders };
  const warm = await measure(command, { copies: 1, heldGib: 0 }, LIMIT_MOST);
  write("runs.jsonl", { ...warm, warmup: true });
  console.log(JSON.stringify({ ...warm, warmup: true }));
  if (!warm.runs.every(({ ok }) => ok)) {
    write("runs.jsonl", { void: `${named.project} ${named.command} fails alone`, ...named, round });
    continue;
  }
  const limit = Math.min(LIMIT_MOST, Math.max(LIMIT_LEAST, warm.makespan * 1000 * LIMIT_FACTOR));
  for (const [order, point] of pointsOf(round).entries()) {
    if (performance.now() - began > MEASURE_LIMIT) {
      write("runs.jsonl", { skipped: true, ...named, ...point, round });
      continue;
    }
    const measured = { ...(await measure(command, point, limit)), order, warmup: false };
    write("runs.jsonl", measured);
    console.log(JSON.stringify(measured));
  }
  rmSync(join(root, `${named.project}-${named.command}`), { recursive: true, force: true });
}
