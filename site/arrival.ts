import { seen } from "./dom.ts";
import type { Rendering } from "./lifetime.ts";
import { easeOf, lessMotion, onLessMotionChange, timeOf } from "./motion.ts";

/**
 * Every arrival of the site goes through this file: the one place that decides whether a part of the page comes in,
 * and that knows how it ends. A part comes in on the first rendering of the visit only, when its own condition holds
 * and the reader accepts movement; otherwise it is shown as it ends. It stops the moment the rendering ends or the
 * reader asks for less movement, and then too it ends as it would have.
 */
export interface Part {
  /** The motion: every animation it starts goes through `animate` with `signal`. Resolves when all have finished. */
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
  // The motion stops first (what it started is cancelled), then the part is shown as it ends: once, however it went.
  const settle = () => {
    arrival.abort();
    part.end();
  };
  Promise.race([part.play(signal), ended(signal)]).then(settle, (reason) => {
    settle();
    // A motion that was stopped is no mistake; anything else is one, and is reported as an error of the page.
    if (!(reason instanceof DOMException && reason.name === "AbortError")) reportError(reason);
  });
}

/** Rejects when the signal aborts, at once if it has. */
function ended(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
}

/** Who comes from outside the site sees the first screen come in; who comes from another page of it finds the first
    screen as it lives. */
export const cameFromOutside = (): boolean => !document.referrer.startsWith(location.origin);

/** One motion of a part: the end of its arrival cancels it. The only place of the site that starts an animation. */
export function animate(
  element: Element,
  keyframes: Keyframe[],
  timing: KeyframeAnimationOptions,
  signal: AbortSignal,
): Animation {
  const animation = element.animate(keyframes, timing);
  signal.addEventListener("abort", () => animation.cancel(), { once: true });
  return animation;
}

/** Resolves when every one of the animations has finished; rejects when one is cancelled. */
export async function finished(moving: Animation[]): Promise<void> {
  await Promise.all(moving.map((animation) => animation.finished));
}

/** Plays the animations once `element` is seen, `threshold` of it: until then each holds its first frame. */
export async function onceSeen(
  element: Element,
  threshold: number,
  moving: Animation[],
  signal: AbortSignal,
): Promise<void> {
  for (const animation of moving) animation.pause();
  await seen(element, threshold, signal);
  for (const animation of moving) animation.play();
  await finished(moving);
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

/** A block of a section rises from a little lower as it comes in. */
const COMES_IN: Keyframe[] = [
  { opacity: 0, translate: "0 28px" },
  { opacity: 1, translate: "0 0" },
];
/** How much of a section is on the screen when its blocks start to rise. */
const SECTION_SEEN = 0.12;

/** A section below the first screen comes in as it enters the screen: its blocks, then the steps of its lists, rise one
    after the other. Shown as it ends, it is simply there. */
export function comingIn(section: HTMLElement): Part {
  return {
    play(signal) {
      const blocks = section.querySelectorAll(
        ":scope > .page > :not(ol), :scope > .page > ol > li",
      );
      const rising = [...blocks].map((block, order) =>
        animate(block, COMES_IN, riseOf(order), signal),
      );
      return onceSeen(section, SECTION_SEEN, rising, signal);
    },
    end() {},
  };
}
