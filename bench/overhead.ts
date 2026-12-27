// What Menisk adds to one command on a machine where nothing else runs:
//   bun bench/overhead.ts --menisk <program>
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { launch } from "./launch.ts";
import { median, quantile } from "./stats.ts";

const TIMES = 100;

const { values } = parseArgs({ options: { menisk: { type: "string", default: "menisk" } } });
const { MENISK_JOB: _, ...inherited } = process.env;
const env = {
  ...inherited,
  HOME: mkdtempSync(join(tmpdir(), "bench-home-")),
  MENISK_NO_UPDATE_CHECK: "1",
};

async function timed(command: readonly string[]): Promise<number> {
  const began = performance.now();
  const ok = await launch({ command, folder: process.cwd(), env }, new AbortController().signal);
  if (!ok) throw new Error(`failed: ${command.join(" ")}`);
  return performance.now() - began;
}

const bare: number[] = [];
const queued: number[] = [];
for (let n = 0; n < TIMES; n++) {
  bare.push(await timed(["true"]));
  queued.push(await timed([values.menisk, "run", "--", "true"]));
}
for (const [name, times] of [
  ["bare", bare],
  ["menisk run", queued],
] as const) {
  console.log(
    `overhead ${name}: median ${median(times).toFixed(1)} ms, p95 ${quantile(times, 0.95).toFixed(1)} ms`,
  );
}
