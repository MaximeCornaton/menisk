// What the door of the tests (`scripts/test.ts`) tells the guard of `bun test` (`scripts/test-guard.ts`): that the run
// comes from it, so has its limit of time. Not part of the program.

/**
 * The variable of the environment that holds the process id of the door, set by no one else. The guard lets through
 * only the `bun test` whose parent that is: every program a test starts inherits the variable, and a `bun test` among
 * them has another parent. Taking the variable away would not do: `Bun.spawn` with no `env` gives the environment as
 * it was at the start of the process.
 */
export const DOOR_MARK = "MENISK_TEST_DOOR";
