// What comes in below the first screen: the parts of a section, each its own way, once the reader comes to them.
import {
  type Animatable,
  animate,
  appear,
  arrive,
  finished,
  type Holdable,
  onceSeen,
  type Part,
  type Running,
  riseOf,
  type Sight,
  settling,
  sightOf,
} from "./arrival.ts";
import type { Rendering } from "./lifetime.ts";
import { distanceOf } from "./motion.ts";

/** A part comes from how it starts to how the page lays it out, which only the page says: a way has no end. */
const start = (how: Keyframe): Keyframe[] => [{ offset: 0, ...how }];
const from = (place: string) => start({ opacity: 0, translate: place });

/** The ways a part comes in; the distances are the theme's. */
export const WAYS = {
  left: from("calc(-1 * var(--from-side)) 0"),
  right: from("var(--from-side) 0"),
  above: from("0 calc(-1 * var(--from-above))"),
  below: from("0 var(--from-below)"),
  /** Into a small picture, whose frame is near. */
  near: from("0 calc(-1 * var(--from-near))"),
};
export type Way = keyof typeof WAYS;

/** How a part of a bar starts: from nothing, to its width. */
const FROM_NO_WIDTH = start({ width: "0" });

/** What comes in, and its way. */
export type Coming<Moving = Element> = readonly [part: Moving, way: Way];

/** The motions of parts that come in one after the other. */
const started = <Moving extends Running>(
  parts: readonly Coming<Animatable<Moving>>[],
  signal: AbortSignal,
): Moving[] => parts.map(([part, way], order) => animate(part, WAYS[way], riseOf(order), signal));

/** Parts that come in together, one after the other, once `sight` tells that what holds them is on the screen. Shown as
    they end, they are simply there. */
export function comingTogether(sight: Sight, parts: readonly Coming<Animatable<Holdable>>[]): Part {
  return {
    play(signal) {
      const moving = started(parts, signal);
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

/** The new parts of a picture already drawn land in it, one after the other. */
export function land(life: AbortSignal, parts: Iterable<Animatable<Running>>): void {
  const landing = Array.from(parts, (part) => [part, "near"] as const);
  appearing(life, landing.length, (signal) => started(landing, signal));
}

/** The new parts of a bar already drawn widen in it, all at once and as its others close (`--settle`): a width that says
    a quantity never says more than it. */
export function widen(life: AbortSignal, parts: readonly Animatable<Running>[]): void {
  appearing(life, parts.length, (signal) =>
    parts.map((part) => animate(part, FROM_NO_WIDTH, settling(), signal)),
  );
}

/** What is new, if anything is, appears by the motions that `begin` starts. */
function appearing(
  life: AbortSignal,
  count: number,
  begin: (signal: AbortSignal) => Running[],
): void {
  if (count > 0) appear({ play: (signal) => finished(begin(signal)), end() {} }, life);
}
