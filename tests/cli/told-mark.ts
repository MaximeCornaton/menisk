/** The variable that names the file where `told.ts` writes what a program does: set by `TestMachine.told`. */
export const TOLD = "MENISK_TEST_TOLD";
/**
 * What is told: a wait for the lock of a database file or for an answer within a limit, with its milliseconds, and a
 * look at the memory of a command, with the GB it saw.
 */
export type Told = "lock" | "within" | "look";
