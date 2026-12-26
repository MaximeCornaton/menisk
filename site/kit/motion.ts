/**
 * The motion of the site, and who decides it. Motion that code starts (every arrival, arrival.ts) reads
 * `lessMotion()`, here only. Motion that CSS runs alone (transitions of the interface, the changes of page) reads
 * the media query in CSS, where it is its one home. Never both for one motion.
 */

/** The times and easings of scale.css that code moves with: one rhythm for CSS and code. */
export const TIMES = [
  "--stagger",
  "--rise-time",
  "--settle-time",
  "--spin-time",
  "--roll-time",
  "--roll-beat",
  "--type-time",
  "--print-beat",
] as const;
export const EASES = ["--rise-ease", "--ease-soft", "--spin-ease"] as const;
/** The distances of the theme that code reads as values. Keyframes do not: they name the token, `var(--...)`. */
export const DISTANCES = ["--comes-in-above"] as const;
export type Time = (typeof TIMES)[number];
export type Ease = (typeof EASES)[number];
export type Distance = (typeof DISTANCES)[number];

/** The position of a reel, which base.css registers (at rest: 0, its first value) and code turns, and the place of
    each value in it (reel.ts). */
export const REEL = "--reel";
export const PLACE = "--place";

const theme = (token: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(token).trim();

/**
 * The reader's wish for less movement: asked of the browser once, then followed through its changes only. A list that
 * is listened to must not be read in between: Chrome lets a read of its `matches` take the change it was about to
 * report, so a frame loop that read it on every frame made the page deaf to a wish turned on mid arrival (21 Dec).
 * Asked on first use, so that a module can be loaded where there is no browser (the tests).
 */
interface Wish {
  now: boolean;
  changes: EventTarget;
}
let wish: Wish | undefined;
function followed(): Wish {
  if (wish) return wish;
  const list = matchMedia("(prefers-reduced-motion: reduce)");
  const asked: Wish = { now: list.matches, changes: new EventTarget() };
  list.addEventListener("change", () => {
    // Read as it reports its change, the one moment a read takes nothing from it.
    asked.now = list.matches;
    asked.changes.dispatchEvent(new Event("change"));
  });
  wish = asked;
  return asked;
}

/** Whether the reader asks for less movement now: then nothing that code starts moves. */
export function lessMotion(): boolean {
  return followed().now;
}

/** Calls `changed` each time the reader changes that wish, as long as `life` lasts. */
export function onLessMotionChange(changed: () => void, life: AbortSignal): void {
  followed().changes.addEventListener("change", changed, { signal: life });
}

/** A time of the theme in milliseconds. */
export function timeOf(token: Time): number {
  // The kit reaches nothing outside its folder, so it cannot take the second of the program.
  const MS_PER_SECOND = 1_000;
  const value = theme(token);
  const amount = Number.parseFloat(value);
  return value.endsWith("ms") ? amount : amount * MS_PER_SECOND;
}

/** A distance of the theme, as written there, for what cannot read the theme itself (the margin of an observer). */
export function distanceOf(token: Distance): string {
  return theme(token);
}

/** An easing of the theme, as the animations of code take it. */
export function easeOf(token: Ease): string {
  return theme(token);
}
