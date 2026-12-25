// What every run of the sources under the tests is given, by the door of the tests and by the helpers that start one
// with an environment of their own. Not part of the program.

/**
 * Bun keeps what it compiles of the sources under the home, where tests read what Menisk alone makes. The compiled
 * program compiles nothing and keeps nothing there.
 */
export const NO_CACHE_IN_HOME = { BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0" } as const;
