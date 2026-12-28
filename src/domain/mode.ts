// How far the large jobs may go: a choice made at a terminal, which the queue keeps.

export const MODES = ["balanced", "full"] as const;

export type Mode = (typeof MODES)[number];

/** The mode a word names, undefined for a word that names none. */
export const modeNamed = (word: string): Mode | undefined => MODES.find((mode) => mode === word);

/** The choice as the queue keeps it: the word of whoever wrote it, which may be a newer menisk's. */
export interface Choice {
  mode: string;
  /** Epoch milliseconds. */
  chosenAt: number;
}

/** `full` where it counts. Where none is told, the mode is balanced, which is what goes without saying. */
export interface Full {
  name: "full";
  /** Epoch milliseconds of its choice. */
  since: number;
}

/** `full` as it is told at an instant. */
export interface AgedFull extends Full {
  /** Milliseconds since its choice, by the calendar: it outlives the reboot that restarts every other clock. */
  age: number;
}

/**
 * Whether a system offers a mode: `full` books memory that only a system that lends it can give. One that kills
 * instead would kill, so there the choice never counts.
 */
export const offers = (mode: Mode, lendsMemory: boolean): boolean =>
  mode === "balanced" || lendsMemory;

/** `full` when it was chosen and the system offers it: a word that is absent or unknown is balanced. */
export function fullOf(choice: Choice | undefined, lendsMemory: boolean): Full | undefined {
  if (!choice || modeNamed(choice.mode) !== "full" || !offers("full", lendsMemory))
    return undefined;
  return { name: "full", since: choice.chosenAt };
}

export const aged = (full: Full, now: number): AgedFull => ({
  ...full,
  age: Math.max(0, now - full.since),
});
