/**
 * How long what a drawing starts lives. The home page is drawn again when the language changes: whatever the previous
 * drawing started (frame loops, observers, listeners, arrivals) ends with it, so nothing piles up. Everything a drawing
 * starts takes the life of the rendering it belongs to.
 */
export interface Rendering {
  /** Aborted when the next rendering starts. */
  life: AbortSignal;
  /** The first rendering of the visit: the only one whose parts may come in (site/kit/arrival.ts). */
  first: boolean;
}

/** What is drawn once for the whole visit (the glass, the surface, the agents at work): its rendering never ends. */
export const page: Rendering = { life: new AbortController().signal, first: true };

let current: AbortController | undefined;

/** A new rendering of the page: the previous one, if any, ends now. */
export function newRendering(): Rendering {
  const first = !current;
  current?.abort();
  current = new AbortController();
  return { life: current.signal, first };
}

/**
 * Does `act` when `life` ends, or at once if it has ended: what a drawing starts is undone either way, even when it was
 * started too late. The one place of the site that listens for the end of a life.
 */
export function onEnd(life: AbortSignal, act: () => void): void {
  if (life.aborted) act();
  else life.addEventListener("abort", act, { once: true });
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
