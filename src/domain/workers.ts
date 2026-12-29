import type { NormalLine } from "./command-line.ts";
import type { Limits } from "./machine.ts";

/**
 * Test runners start one worker per core by default, each with the whole program in memory: nine jest workers once
 * took 16 GB. The caller's own values win. The threads of one program share its memory, so nothing limits them: a
 * type-check held to one thread needs as much, for longer.
 */
const workerLimits = ({ workers }: Limits): Record<string, string> => ({
  VITEST_MAX_FORKS: String(workers),
  VITEST_MAX_THREADS: String(workers),
  // vitest takes its minimum from the number of cores, and refuses one above the maximum.
  VITEST_MIN_FORKS: "1",
  VITEST_MIN_THREADS: "1",
});

/**
 * jest itself, and nothing that may be a script of the project with its name (`npm run jest`, `yarn jest`): a script
 * holds options of its own, which jest refuses beside this one.
 */
const JEST = /^(npx |pnpm exec )?jest( |$)|^npx jest@|\/jest( |$)/;
const SAYS_ITS_WORKERS = /runInBand|maxWorkers| -[iw]( |$)/;

export type Environment = Record<string, string | undefined>;

export function limitedEnvironment(env: Environment, limits: Limits): Environment {
  const missing = Object.entries(workerLimits(limits)).filter(([name]) => !env[name]);
  return { ...env, ...Object.fromEntries(missing) };
}

/**
 * jest reads its number of workers from its arguments only: the option goes after those of the command, where its
 * wrapper does not read it. A command inside one word (`env -S 'npx jest'`) has no place for it, and runs as it is.
 */
export function limitedCommand({ raw, words, span }: NormalLine, { workers }: Limits): string[] {
  const line = words.join(" ");
  if (!span || !JEST.test(line) || SAYS_ITS_WORKERS.test(line)) return [...raw];
  return [...raw.slice(0, span.to), `--maxWorkers=${workers}`, ...raw.slice(span.to)];
}
