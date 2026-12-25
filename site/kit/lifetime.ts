/**
 * How long what a drawing starts lives. The home page is drawn again when the language changes: whatever the previous
 * drawing started (frame loops, observers, listeners, arrivals) ends with it, so nothing piles up. Everything a drawing
 * starts takes the life of the rendering it belongs to.
 */
export interface Rendering {
  /** Aborted when the next rendering starts. */
  life: AbortSignal;
  /** The first rendering of the visit, made before anything was on the screen: the only one whose parts may come in
      (arrival.ts). */
  first: boolean;
}

/** What is drawn once for the whole visit (what stays across a change of language): its rendering never ends. */
export const page: Rendering = { life: new AbortController().signal, first: true };

/** Whether the reader has seen something of this page: what the build wrote, shown before the script ran. */
const painted = () => performance.getEntriesByType("paint").length > 0;

/** The renderings of one page, one after the other: each new one ends the one before it. */
export function renderings(): () => Rendering {
  let current: AbortController | undefined;
  return () => {
    // What is already on the screen is shown as it ends, never taken away to come in again.
    const first = !current && !painted();
    current?.abort();
    current = new AbortController();
    return { life: current.signal, first };
  };
}

/** A new rendering of the page: the previous one, if any, ends now. */
export const newRendering = renderings();

/**
 * Does `act` when `life` ends, or at once if it has ended: what a drawing starts is undone either way, even when it was
 * started too late. The one place of the site that listens for the end of a life.
 */
export function onEnd(life: AbortSignal, act: () => void): void {
  if (life.aborted) act();
  else life.addEventListener("abort", act, { once: true });
}

/** What was stopped is no mistake; anything else is one, and is reported as an error of the page. */
export function reportUnlessStopped(reason: unknown): void {
  if (!(reason instanceof DOMException && reason.name === "AbortError")) reportError(reason);
}

/** Resolves after `ms` milliseconds; rejects when `life` ends first. */
export function wait(ms: number, life: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    onEnd(life, () => {
      clearTimeout(timer);
      reject(life.reason);
    });
  });
}
