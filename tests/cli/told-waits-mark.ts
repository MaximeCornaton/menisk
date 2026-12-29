/**
 * The variable that names the file where `told-waits.ts` writes what a program asks to wait: set by
 * `TestMachine.toldWaits`.
 */
export const WAITS_TOLD = "MENISK_TEST_WAITS_TOLD";
/** The two waits told: for the lock of a database file, and for an answer within a limit. */
export type Wait = "lock" | "within";
