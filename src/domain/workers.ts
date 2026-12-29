import type { NormalLine } from "./command-line.ts";
import type { Limits } from "./machine.ts";
import { readerOfOptions } from "./tool-reading.ts";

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

export type Environment = Record<string, string | undefined>;

export function limitedEnvironment(env: Environment, limits: Limits): Environment {
  const missing = Object.entries(workerLimits(limits)).filter(([name]) => !env[name]);
  return { ...env, ...Object.fromEntries(missing) };
}

/**
 * A runner that reads its number of workers from its arguments only (`tools.ts`): the option goes first among them,
 * where neither a wrapper nor a `--` of the command takes it. A command inside one word (`env -S 'npx jest'`) has no
 * place for it, and runs as it is.
 */
export function limitedCommand({ raw, words, span }: NormalLine, { workers }: Limits): string[] {
  const read = span && readerOfOptions(words);
  const limit = read?.tool.workers;
  if (!span || !limit || limit.said.test(words.slice(read.program).join(" "))) return [...raw];
  // The arguments of the command stand in `raw` as in `words`, whose first word is its program.
  const place = span.from - 1 + read.options;
  return [...raw.slice(0, place), `${limit.option}=${workers}`, ...raw.slice(place)];
}
