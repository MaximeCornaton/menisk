import { animate } from "./arrival.ts";
import { PLACE, REEL } from "./motion.ts";

/**
 * A reel: every value stands in one window (page.css, `.roll`), stacked at its place, and turning the reel moves one
 * number, its position (`--reel`): 6.5 is halfway from the seventh value to the eighth. At rest it shows its first.
 * It knows where it stands from the turn it started, never from the page: a frame that asks costs no style.
 */
export interface Reel {
  /** The window the values stand in. */
  roll: HTMLElement;
  /** Where the reel stands now, in values. */
  position(): number;
  /** Turns the reel from where it stands to `to`, and holds it there until the end of its arrival cancels the turn. */
  turn(
    to: number,
    timing: Pick<KeyframeAnimationOptions, "delay" | "duration" | "easing">,
    signal: AbortSignal,
  ): Animation;
}

/** Puts the values in the window, the reel at rest on the first. */
export function fillReel(roll: HTMLElement, values: HTMLElement[]): Reel {
  for (const [place, value] of values.entries()) value.style.setProperty(PLACE, String(place));
  roll.replaceChildren(...values);
  let from = 0;
  let to = 0;
  let turning: Animation | undefined;
  const position = () => {
    // Before its delay a turn has no progress yet; held at its end, all of it.
    const progress = turning?.effect?.getComputedTiming().progress ?? 0;
    return from + (to - from) * progress;
  };
  return {
    roll,
    position,
    turn(next, timing, signal) {
      from = position();
      to = next;
      turning = animate(
        roll,
        [{ [REEL]: from }, { [REEL]: to }],
        { ...timing, fill: "forwards" },
        signal,
      );
      return turning;
    },
  };
}
