import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { arrive, type Part } from "../site/arrival.ts";
import { levelAlong } from "../site/draw/liquid.ts";
import { newRendering, type Rendering, wait } from "../site/lifetime.ts";

/** The reader's wish for less movement, as the browser tells it: it can change while the page is open. It counts the
    reads of `matches` made outside the report of a change, the reads that can take a change from Chrome. */
class Wish extends EventTarget implements MediaQueryList {
  #matches = false;
  #reporting = false;
  readsBetweenChanges = 0;
  readonly media = "(prefers-reduced-motion: reduce)";
  onchange = null;
  get matches(): boolean {
    if (!this.#reporting) this.readsBetweenChanges++;
    return this.#matches;
  }
  addListener(): void {}
  removeListener(): void {}
  turn(on: boolean): void {
    this.#matches = on;
    this.#reporting = true;
    this.dispatchEvent(new Event("change"));
    this.#reporting = false;
  }
}
const wish = new Wish();
const before = globalThis.matchMedia;
Object.assign(globalThis, { matchMedia: () => wish });
afterAll(() => Object.assign(globalThis, { matchMedia: before }));
beforeEach(() => {
  wish.turn(false);
});

/** What an aborted motion rejects with, as a cancelled animation does. */
const stopped = () => new DOMException("stopped", "AbortError");
/** Lets every promise chain that is due settle. */
const settled = () => Bun.sleep(0);

/** A part whose motion is in the test's hands: it records what the facade did to it. */
function partOf(motion: (signal: AbortSignal) => Promise<void>) {
  const seen = { plays: 0, ends: 0, signal: new AbortController().signal };
  const part: Part = {
    play: (signal) => {
      seen.plays++;
      seen.signal = signal;
      return motion(signal);
    },
    end: () => {
      seen.ends++;
    },
  };
  return { part, seen };
}
const rendering = (first = true): Rendering & { stop: () => void } => {
  const life = new AbortController();
  return { life: life.signal, first, stop: () => life.abort(stopped()) };
};
/** A motion that runs until its signal ends it, as an animation does. */
const untilStopped = (signal: AbortSignal) =>
  new Promise<void>((_, reject) => signal.addEventListener("abort", () => reject(stopped())));

describe("an arrival", () => {
  test("ends once, after its motion is done", async () => {
    const done = Promise.withResolvers<void>();
    const { part, seen } = partOf(() => done.promise);
    arrive(part, rendering(), true);
    await settled();
    expect([seen.plays, seen.ends]).toEqual([1, 0]);
    done.resolve();
    await settled();
    expect(seen.ends).toBe(1);
    // What the motion started is cancelled with it: nothing of it stays once the part shows its end.
    expect(seen.signal.aborted).toBe(true);
  });

  test("ends once when its motion is cancelled", async () => {
    const { part, seen } = partOf(() => Promise.reject(stopped()));
    arrive(part, rendering(), true);
    await settled();
    expect(seen.ends).toBe(1);
  });

  test("ends once when its rendering ends, even if its motion does not listen", async () => {
    const { part, seen } = partOf(() => new Promise(() => {}));
    const drawn = rendering();
    arrive(part, drawn, true);
    drawn.stop();
    await settled();
    expect(seen.ends).toBe(1);
    expect(seen.signal.aborted).toBe(true);
  });

  test("stops and ends once when the reader asks for less movement while it moves", async () => {
    const { part, seen } = partOf(untilStopped);
    arrive(part, rendering(), true);
    await settled();
    wish.turn(true);
    await settled();
    expect([seen.plays, seen.ends, seen.signal.aborted]).toEqual([1, 1, true]);
    // Over, it hears the wish no more.
    wish.turn(false);
    wish.turn(true);
    await settled();
    expect(seen.ends).toBe(1);
  });

  test("does not move for who asked for less movement: it is shown as it ends", () => {
    wish.turn(true);
    const { part, seen } = partOf(untilStopped);
    arrive(part, rendering(), true);
    expect([seen.plays, seen.ends]).toEqual([0, 1]);
  });

  test("asks the browser for the wish once, then only follows its changes", async () => {
    const { part } = partOf(untilStopped);
    arrive(part, rendering(), true);
    wish.turn(true);
    wish.turn(false);
    arrive(partOf(untilStopped).part, rendering(), true);
    await settled();
    expect(wish.readsBetweenChanges).toBeLessThanOrEqual(1);
  });

  test("does not move when its own condition fails, nor on a rendering after the first", () => {
    const own = partOf(untilStopped);
    arrive(own.part, rendering(), false);
    const later = partOf(untilStopped);
    arrive(later.part, rendering(false), true);
    expect([own.seen.plays, own.seen.ends, later.seen.plays, later.seen.ends]).toEqual([
      0, 1, 0, 1,
    ]);
  });

  test("a mistake in a motion is not hidden, and the part still ends", async () => {
    const mistake = new Error("a mistake");
    const heard: unknown[] = [];
    const reported = globalThis.reportError;
    Object.assign(globalThis, { reportError: (error: unknown) => heard.push(error) });
    const { part, seen } = partOf(() => Promise.reject(mistake));
    arrive(part, rendering(), true);
    await settled();
    Object.assign(globalThis, { reportError: reported });
    expect(seen.ends).toBe(1);
    expect(heard).toEqual([mistake]);
  });
});

describe("a rendering", () => {
  test("ends the one before it, and only the first is the first", () => {
    const first = newRendering();
    const second = newRendering();
    expect([first.first, second.first]).toEqual([true, false]);
    expect([first.life.aborted, second.life.aborted]).toEqual([true, false]);
  });

  test("a wait ends with its life", async () => {
    const life = new AbortController();
    // Read after the abort has had its turn, not awaited: a wait that ignores its life fails here instead of hanging.
    const outcome = { reason: "" };
    wait(60_000, life.signal).catch((error: Error) => {
      outcome.reason = error.message;
    });
    life.abort(stopped());
    await settled();
    expect(outcome.reason).toBe("stopped");
    expect(await wait(0, new AbortController().signal)).toBeUndefined();
  });
});

describe("the water along a reel", () => {
  const level = levelAlong([0, 0.08], [6, 0.35], [7, 0.6], [8, 0.85], [9, 1.08]);

  test("is at each landing's level when the reel stands there, and where it starts before", () => {
    expect([0, 6, 7, 8, 9].map(level)).toEqual([0.08, 0.35, 0.6, 0.85, 1.08]);
  });

  test("rises in a straight line while the reel turns", () => {
    expect(level(3)).toBeCloseTo((0.08 + 0.35) / 2, 10);
    expect(level(7.5)).toBeCloseTo((0.6 + 0.85) / 2, 10);
  });

  test("goes past the last landing as far as the reel goes past it", () => {
    expect(level(9.2)).toBeCloseTo(1.08 + 0.2 * (1.08 - 0.85), 10);
  });

  test("stays where it starts when there is nothing to land on", () => {
    const still = levelAlong([0, 1.08]);
    expect([0, 3, 9].map(still)).toEqual([1.08, 1.08, 1.08]);
  });
});
