/** A shell script that a test acts on once the script has said it is ready. */
export interface ReadyScript {
  /** Its traps, and what it starts in the background: all of it is in place before it says so. */
  setUp: string;
  /** The line that says so. */
  say: string;
  /** What it goes on with. */
  goesOn: string;
}

/**
 * The one order of such a script. Whatever a test does once it has read the line finds the whole of `setUp`: a
 * signal that came before a trap, or a kill that came before a fork, would test something else.
 */
export const readyScript = ({ setUp, say, goesOn }: ReadyScript) => [setUp, say, goesOn].join("\n");
