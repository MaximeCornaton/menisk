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

/** The last part of a path, as either system writes it. */
const nameOf = (path: string | undefined): string => path?.split(/[\\/]/).at(-1) ?? "";
const RUNNER = /^(npx|pnpm)(\.cmd|\.exe)?$/;
const RUNTIME = /^(node|nodejs|bun)(\.exe)?$/;
/** Programs that run the command they are given: `time jest`, `env CI=1 jest`. */
const WRAPPER = /^(time|env|nice|nohup|command|exec)(\.exe)?$/;
/** A jest as a program or as a script: `jest`, `jest.cmd`, `.bin/jest`, `jest/bin/jest`, `jest.js`. */
const JEST = /^jest(\.js|\.cmd|\.exe)?$/;

/** What a wrapper leaves: the words from the command it runs (its own options and `NAME=value` words skipped). */
function wrapped(words: readonly string[]): readonly string[] {
  if (!WRAPPER.test(nameOf(words[0]))) return words;
  const rest = words.slice(1);
  const at = rest.findIndex((word) => !word.startsWith("-") && !/^\w+=/.test(word));
  return at < 0 ? [] : wrapped(rest.slice(at));
}

/**
 * Jest is what the program word says: `jest`, `npx jest`, `pnpm exec jest`, or the script a runtime runs,
 * `node <path>/jest`, with a wrapper before any of them. Never an argument that merely names such a file.
 */
function isJest(command: readonly string[]): boolean {
  const [program, ...rest] = wrapped(command);
  const name = nameOf(program);
  if (JEST.test(name)) return true;
  if (RUNNER.test(name))
    return name.startsWith("npx") ? rest[0] === "jest" : rest[0] === "exec" && rest[1] === "jest";
  // The first word that is not an option is the script (`node --inspect jest.js`).
  return RUNTIME.test(name) && JEST.test(nameOf(rest.find((word) => !word.startsWith("-"))));
}
const SAYS_ITS_WORKERS = /runInBand|maxWorkers| -[iw]( |$)/;

export type Environment = Record<string, string | undefined>;

export function limitedEnvironment(env: Environment, capacity: Capacity): Environment {
  const missing = Object.entries(workerLimits(capacity)).filter(([name]) => !env[name]);
  return { ...env, ...Object.fromEntries(missing) };
}

/** jest reads its number of workers from its arguments only. */
export function limitedCommand(command: readonly string[], { workers }: Capacity): string[] {
  const line = command.join(" ");
  return isJest(command) && !SAYS_ITS_WORKERS.test(line)
    ? [...command, `--maxWorkers=${workers}`]
    : [...command];
}
