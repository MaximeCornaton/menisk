import { animate, finished } from "./arrival.ts";
import { PLACE, REEL } from "./motion.ts";

/**
 * A reel: every value stands in one window (page.css, `.roll`), stacked at its place, and turning the reel moves one
 * number, its position (`--reel`): 6.5 is halfway from the seventh value to the eighth. At rest it shows its first.
 * It knows where it stands from the turn it started, never from the page: a frame that asks costs no style. A reader of
 * the page hears the value it stands on, never the ones it passes.
 */
export interface Reel {
  /** Where the reel stands now, in values. */
  position(): number;
  /** Turns the reel from where it stands to `to`, and holds it there until the end of its arrival cancels the turn.
      Resolves when it stands there; rejects if the turn is cancelled first. */
  turn(to: number, timing: Turning, signal: AbortSignal): Promise<void>;
}

/** How a turn goes: when it starts, how long it lasts, how it eases. */
export type Turning = Pick<KeyframeAnimationOptions, "delay" | "duration" | "easing">;

/** What a reel needs of a value: its place in the window, and whether a reader of the page hears it. */
export type Value = Pick<Element, "setAttribute" | "removeAttribute"> & {
  style: Pick<CSSStyleDeclaration, "setProperty">;
};

/** What a reel needs of a turn that moves it: to cancel it, to read where it is, and to know when it ends. */
export type Turned = Pick<Animation, "cancel" | "effect"> & { finished: Promise<unknown> };

/** What a reel needs of its window: to hold the values, and to move them. */
export interface Roll<Held extends Value> {
  replaceChildren(...values: Held[]): void;
  animate: (keyframes: Keyframe[], timing: KeyframeAnimationOptions) => Turned;
}

/** Puts the values in the window, the reel at rest on the first. */
export function fillReel<Held extends Value>(
  roll: Roll<NoInfer<Held>>,
  values: readonly Held[],
): Reel {
  for (const [place, value] of values.entries()) value.style.setProperty(PLACE, String(place));
  roll.replaceChildren(...values);
  const standOn = (place: number) => {
    for (const [each, value] of values.entries())
      if (each === place) value.removeAttribute("aria-hidden");
      else value.setAttribute("aria-hidden", "true");
  };
  standOn(0);
  let from = 0;
  let to = 0;
  let turning: Turned | undefined;
  const position = () => {
    // Before its delay a turn has no progress yet; held at its end, all of it.
    const progress = turning?.effect?.getComputedTiming().progress ?? 0;
    return from + (to - from) * progress;
  };
  return {
    position,
    async turn(next, timing, signal) {
      from = position();
      to = next;
      turning = animate(
        roll,
        [{ [REEL]: from }, { [REEL]: to }],
        { ...timing, fill: "forwards" },
        signal,
      );
      await finished([turning]);
      standOn(next);
    },
  };
}
