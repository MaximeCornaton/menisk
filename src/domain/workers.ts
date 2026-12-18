import type { Capacity } from "./machine.ts";

/**
 * Test runners, biome and the Go type-checker start one worker per core by default: one of them
 * loads the whole machine, and nine jest workers once took 16 GB. The caller's own values win.
 */
const workerLimits = ({ threads, workers }: Capacity): Record<string, string> => ({
  RAYON_NUM_THREADS: String(threads),
  GOMAXPROCS: String(threads),
  VITEST_MAX_FORKS: String(workers),
  VITEST_MAX_THREADS: String(workers),
  // vitest takes its minimum from the number of cores, and refuses one above the maximum.
  VITEST_MIN_FORKS: "1",
  VITEST_MIN_THREADS: "1",
});

const JEST = /^(npx |pnpm exec )?jest( |$)|[\\/]jest(\.js|\.cmd|\.exe)?( |$)/;
const SAYS_ITS_WORKERS = /runInBand|maxWorkers| -[iw]( |$)/;

export type Environment = Record<string, string | undefined>;

export function limitedEnvironment(env: Environment, capacity: Capacity): Environment {
  const missing = Object.entries(workerLimits(capacity)).filter(([name]) => !env[name]);
  return { ...env, ...Object.fromEntries(missing) };
}

/** jest reads its number of workers from its arguments only. */
export function limitedCommand(command: readonly string[], { workers }: Capacity): string[] {
  const line = command.join(" ");
  return JEST.test(line) && !SAYS_ITS_WORKERS.test(line)
    ? [...command, `--maxWorkers=${workers}`]
    : [...command];
}
