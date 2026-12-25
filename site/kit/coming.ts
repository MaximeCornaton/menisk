// What comes in below the first screen: the parts of a section, each its own way, once the reader comes to them.
import {
  type Animatable,
  animate,
  arrive,
  type Holdable,
  onceSeen,
  type Part,
  riseOf,
  type Sight,
  sightOf,
} from "./arrival.ts";
import type { Rendering } from "./lifetime.ts";
import { distanceOf } from "./motion.ts";

/** A part comes from a place of its own to where the page puts it, which only the page says: a way has no end. */
const from = (place: string): Keyframe[] => [{ offset: 0, opacity: 0, translate: place }];

/** The ways a part comes in; the distances are the theme's. */
export const WAYS = {
  left: from("calc(-1 * var(--from-side)) 0"),
  right: from("var(--from-side) 0"),
  above: from("0 calc(-1 * var(--from-above))"),
  below: from("0 var(--from-below)"),
};
export type Way = keyof typeof WAYS;

/** What comes in, and its way. */
export type Coming<Moving = Element> = readonly [part: Moving, way: Way];

/** Parts that come in together, one after the other, once `sight` tells that what holds them is on the screen. Shown as
    they end, they are simply there. */
export function comingTogether(sight: Sight, parts: readonly Coming<Animatable<Holdable>>[]): Part {
  return {
    play(signal) {
      const moving = parts.map(([part, way], order) =>
        animate(part, WAYS[way], riseOf(order), signal),
      );
      // When its top passes a line of the window (scale.css), which anything reaches, however tall it is.
      // A margin of an observer takes pixels or a part of the window, never a calculation: the line is drawn up from the
      // bottom of the window by the token's part.
      const line = { rootMargin: `0px 0px -${distanceOf("--comes-in-above")} 0px` };
      return onceSeen(sight, line, moving, signal);
    },
    end() {},
  };
}

/** Parts come in when `group`, which holds them, comes on the screen; with none named, it comes in whole, from below. */
export function comeIn(
  rendering: Rendering,
  group: Element,
  parts: readonly Coming[] = [[group, "below"]],
): void {
  arrive(comingTogether(sightOf(group), parts), rendering, true);
}
