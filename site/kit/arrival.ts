import { seen } from "./dom.ts";
import { onEnd, type Rendering, reportUnlessStopped } from "./lifetime.ts";
import { distanceOf, easeOf, lessMotion, onLessMotionChange, timeOf } from "./motion.ts";

/**
 * Every arrival of the site goes through this file: the one place that decides whether a part of the page comes in,
 * and that knows how it ends. A part comes in on the first rendering of the visit only, when its own condition holds
 * and the reader accepts movement; otherwise it is shown as it ends. It stops the moment the reader asks for less
 * movement, and then too it ends as it would have; when its rendering ends, the next rendering draws it again.
 * An arrival ends by time, never by frames drawn: a part off the screen draws no frame, and still comes to its end.
 */
export interface Part {
  /** The motion: every animation it starts goes through `animate` with `signal`. Resolves when all have finished,
      on timers and animations only: never on frames drawn. */
  play(signal: AbortSignal): Promise<void>;
  /** The end state, the same whether the part moved or not, and whenever its motion stopped. */
  end(): void;
}

/** Draws a part of a rendering: it comes in, or it is shown as it ends. `moves` is the part's own condition. */
export function arrive(part: Part, rendering: Rendering, moves: boolean): void {
  if (!rendering.first || !moves || lessMotion()) {
    part.end();
    return;
  }
  const arrival = new AbortController();
  const signal = AbortSignal.any([rendering.life, arrival.signal]);
  onLessMotionChange(() => {
    if (lessMotion()) arrival.abort();
  }, signal);
  // The motion stops first (what it started is cancelled), then the part is shown as it ends: once, however it went,
  // unless its rendering is gone, drawn again by the next one.
  const settle = () => {
    arrival.abort();
    if (!rendering.life.aborted) part.end();
  };
  Promise.race([part.play(signal), ended(signal)]).then(settle, (reason) => {
    settle();
    reportUnlessStopped(reason);
  });
}

/** Rejects when the signal aborts, at once if it has. */
function ended(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => onEnd(signal, () => reject(signal.reason)));
}

/** Who comes from outside the site sees the first screen come in; who comes from another page of it finds the first
    screen as it lives. */
export const cameFromOutside = (): boolean => !document.referrer.startsWith(location.origin);

/** An animation that runs: the end of its arrival cancels it, and its end is awaited. */
export type Running = Pick<Animation, "cancel"> & { finished: Promise<unknown> };

/** An animation that can be held on its first frame until its time comes. */
export type Holdable = Running & Pick<Animation, "pause" | "play">;

/** What starts an animation: an element, or whatever stands for one. */
export interface Animatable<Moving extends Running> {
  animate(keyframes: Keyframe[], timing: KeyframeAnimationOptions): Moving;
}

/** One motion of a part: the end of its arrival cancels it. The only place of the site that starts an animation. */
export function animate<Moving extends Running>(
  element: Animatable<Moving>,
  keyframes: Keyframe[],
  timing: KeyframeAnimationOptions,
  signal: AbortSignal,
): Moving {
  const animation = element.animate(keyframes, timing);
  onEnd(signal, () => animation.cancel());
  return animation;
}

/** Resolves when every one of the animations has finished; rejects when one is cancelled. */
export async function finished(moving: Running[]): Promise<void> {
  await Promise.all(moving.map((animation) => animation.finished));
}

/** How an element is told to be on the screen, as `how` says: resolves then, rejects when the life ends first. */
export type Sight = (how: IntersectionObserverInit, life: AbortSignal) => Promise<void>;

/** The sight of an element, by the observer of the page. */
export const sightOf =
  (element: Element): Sight =>
  (how, life) =>
    seen(element, life, how);

/** Plays the animations once `sight` tells it is seen as `how` says: until then each holds its first frame. */
export async function onceSeen(
  sight: Sight,
  how: IntersectionObserverInit,
  moving: Holdable[],
  signal: AbortSignal,
): Promise<void> {
  for (const animation of moving) animation.pause();
  await sight(how, signal);
  for (const animation of moving) animation.play();
  await finished(moving);
}

/** Beats of the theme's stagger added at each new line of a sequence. */
export const LINE_BEATS = 3;

/** Parts in the order they come in, each with the line it stands on, given their place in the sequence: one beat
    each, and LINE_BEATS more at each new line. */
export function inSequence<Placed extends { line: number }>(
  parts: readonly Placed[],
): (Placed & { order: number })[] {
  return parts.map((part, index) => ({ ...part, order: index + LINE_BEATS * part.line }));
}

/** When the one that comes `order`-th starts, in milliseconds: one stagger of the theme after the one before. */
export const startOf = (order: number): number => order * timeOf("--stagger");

/** The rise of the theme for the one that comes `order`-th: it holds its first frame until it starts. */
export const riseOf = (order: number): KeyframeAnimationOptions => ({
  delay: startOf(order),
  duration: timeOf("--rise-time"),
  easing: easeOf("--rise-ease"),
  fill: "backwards",
});

/** From a little lower, by a distance of the theme: the way a block comes in when it has none of its own. */
export const FROM_BELOW: Keyframe[] = [
  { opacity: 0, translate: "0 var(--block-rise)" },
  { opacity: 1, translate: "0 0" },
];

/** What comes in, and its way. */
export type Coming = readonly [part: Animatable<Holdable>, way: Keyframe[]];

/** Parts that come in together, one after the other, once `sight` tells that what holds them is on the screen. Shown as
    they end, they are simply there. */
export function comingTogether(sight: Sight, parts: () => Iterable<Coming>): Part {
  return {
    play(signal) {
      const moving = [...parts()].map(([part, way], order) =>
        animate(part, way, riseOf(order), signal),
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

/** What comes in with a section: its blocks, then the steps of its lists, and how it is told to be on the screen. */
export interface Section {
  blocks(): Iterable<Animatable<Holdable>>;
  sight: Sight;
}

/** The section of the page that an element holds. */
export const sectionOf = (element: HTMLElement): Section => ({
  blocks: () => element.querySelectorAll(":scope > .page > :not(ol), :scope > .page > ol > li"),
  sight: sightOf(element),
});

/** A section below the first screen comes in as it enters the screen: its blocks, then the steps of its lists, rise one
    after the other. */
export const comingIn = ({ blocks, sight }: Section): Part =>
  comingTogether(sight, () => Array.from(blocks(), (block) => [block, FROM_BELOW] as const));
