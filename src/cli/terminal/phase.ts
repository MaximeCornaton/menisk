/**
 * What a live screen is at one moment, and what may follow what: the one table of it. `showLive` asks it for each
 * move and does nothing when it says no, so that a signal that comes at the wrong moment (a SIGCONT while the
 * terminal is still being given back, a Ctrl-Z after the end began) changes nothing.
 */
export type Phase =
  /** The terminal is on the screen: it reads and draws. */
  | "running"
  /** Ctrl-Z: the terminal is being given back before the process stops. */
  | "suspending"
  /** Given back, and the process stopped until the shell continues it. */
  | "suspended"
  /** An ending began: it owns the terminal until it has given it back. */
  | "ending"
  /** The promise of the screen is settled. */
  | "over";

export type Event = "pause" | "handedBack" | "resume" | "finish" | "closed";

const NEXT: Record<Phase, Partial<Record<Event, Phase>>> = {
  running: { pause: "suspending", finish: "ending" },
  suspending: { handedBack: "suspended", finish: "ending" },
  suspended: { resume: "running", finish: "ending" },
  ending: { closed: "over" },
  over: {},
};

/** The phase after `event`, or undefined when `event` does nothing in `phase`. */
export function moved(phase: Phase, event: Event): Phase | undefined {
  return NEXT[phase][event];
}
