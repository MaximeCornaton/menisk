/**
 * Test runners, biome and the Go type-checker start one worker per core by default: one of them
 * loads the whole machine, and nine jest workers once took 16 GB. The caller's own values win.
 */
const WORKER_LIMITS: Record<string, string> = {
  RAYON_NUM_THREADS: "3",
  GOMAXPROCS: "3",
  VITEST_MAX_FORKS: "2",
  VITEST_MAX_THREADS: "2",
  // vitest takes its minimum from the number of cores, and refuses one above the maximum.
  VITEST_MIN_FORKS: "1",
  VITEST_MIN_THREADS: "1",
};

const JEST = /^(npx |pnpm exec )?jest( |$)|\/jest( |$)/;
const SAYS_ITS_WORKERS = /runInBand|maxWorkers| -[iw]( |$)/;

export type Environment = Record<string, string | undefined>;

export function limitedEnvironment(env: Environment): Environment {
  const missing = Object.entries(WORKER_LIMITS).filter(([name]) => !env[name]);
  return { ...env, ...Object.fromEntries(missing) };
}

/** jest reads its number of workers from its arguments only. */
export function limitedCommand(command: readonly string[]): string[] {
  const line = command.join(" ");
  return JEST.test(line) && !SAYS_ITS_WORKERS.test(line)
    ? [...command, "--maxWorkers=2"]
    : [...command];
}
