/** A command that the system could not start: a program that is missing, or that may not run. */
export class NotStarted extends Error {}

/** What the system said of a command it could not start, on one line. */
export function whyNotStarted(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).replaceAll(/\s+/g, " ");
}
