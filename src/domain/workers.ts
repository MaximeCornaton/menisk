import { type NormalLine, placeInRaw } from "./command-line.ts";
import type { Limits } from "./machine.ts";
import { runOf } from "./tool-reading.ts";
import { JS } from "./tools.ts";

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

/** How a caller says the number of workers of jest, or that it wants none. */
const SAYS_ITS_WORKERS = /^-[iw]$|runInBand|maxWorkers/;
/** What ends the options: past it, jest takes every word for a test file. */
const END_OF_OPTIONS = "--";

export type Environment = Record<string, string | undefined>;

export function limitedEnvironment(env: Environment, limits: Limits): Environment {
  const missing = Object.entries(workerLimits(limits)).filter(([name]) => !env[name]);
  return { ...env, ...Object.fromEntries(missing) };
}

/**
 * jest reads its number of workers from its arguments only. The option goes to a line whose program is jest, and not to
 * what may be a script of the project with its name, which holds options of its own, that jest refuses beside this one.
 * It goes after those of the command, where its wrapper does not read it, and before a `--` that jest is given. A runner
 * that reads on past the program keeps the first `--` for itself, and is given one when the line has none. A command
 * inside one word (`env -S 'npx jest'`) has no place for it, and runs as it is.
 */
export function limitedCommand({ raw, words, span }: NormalLine, { workers }: Limits): string[] {
  const { at, name, mayBeScript, runnerReadsOn } = runOf(words);
  const says = words.slice(at + 1).some((word) => SAYS_ITS_WORKERS.test(word));
  if (!span || name !== JS.jest || mayBeScript || says) return [...raw];
  const ends = words.flatMap((word, place) => (word === END_OF_OPTIONS ? [place] : []));
  const ofJest = ends.slice(runnerReadsOn ? 1 : 0).find((place) => place > at);
  const place = ofJest === undefined ? span.to : placeInRaw(span, ofJest);
  const added = [`--maxWorkers=${workers}`];
  if (runnerReadsOn && ends.length === 0) added.unshift(END_OF_OPTIONS);
  return [...raw.slice(0, place), ...added, ...raw.slice(place)];
}
