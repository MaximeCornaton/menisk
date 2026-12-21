import { animate } from "./arrival.ts";
import { PLACE, REEL } from "./motion.ts";

/**
 * A reel: every value stands in one window (page.css, `.roll`), stacked at its place, and turning the reel moves one
 * number, its position (`--reel`): 6.5 is halfway from the seventh value to the eighth. At rest it shows its first.
 */
export function fillReel(roll: HTMLElement, values: HTMLElement[]): void {
  for (const [place, value] of values.entries()) value.style.setProperty(PLACE, String(place));
  roll.replaceChildren(...values);
}

/** Where the reel stands now, in values. */
export const positionOf = (roll: Element): number =>
  Number.parseFloat(getComputedStyle(roll).getPropertyValue(REEL));

/** Turns the reel from where it stands to `to`, and holds it there until the end of its arrival cancels the turn. */
export function turn(
  roll: HTMLElement,
  to: number,
  timing: Pick<KeyframeAnimationOptions, "delay" | "duration" | "easing">,
  signal: AbortSignal,
): Animation {
  const from = positionOf(roll);
  return animate(roll, [{ [REEL]: from }, { [REEL]: to }], { ...timing, fill: "forwards" }, signal);
}
