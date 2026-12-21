import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { arrive, inSequence, LINE_BEATS, type Part } from "../site/arrival.ts";
import { frameLoop, writeText } from "../site/dom.ts";
import { AT_REST, calmIn, flow, levelAlong } from "../site/draw/liquid.ts";
import { newRendering, onEnd, type Rendering, wait } from "../site/lifetime.ts";
import { MS_PER_SECOND } from "../site/motion.ts";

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

  // The next rendering draws the part again: the one that ended is not drawn into, and leaves nothing behind.
  test("stops when its rendering ends, even if its motion does not listen, and is not drawn into", async () => {
    const { part, seen } = partOf(() => new Promise(() => {}));
    const drawn = rendering();
    arrive(part, drawn, true);
    drawn.stop();
    await settled();
    expect([seen.ends, seen.signal.aborted]).toEqual([0, true]);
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

describe("an end", () => {
  test("is acted on once when the life ends, and at once when it has", () => {
    const life = new AbortController();
    const acts: string[] = [];
    onEnd(life.signal, () => acts.push("later"));
    expect(acts).toEqual([]);
    life.abort(stopped());
    life.abort(stopped());
    onEnd(life.signal, () => acts.push("at once"));
    expect(acts).toEqual(["later", "at once"]);
  });
});

/** Frames in the test's hands: asked for, then drawn when the test says, each 16 ms after the last. */
class Frames {
  #asked = new Map<number, FrameRequestCallback>();
  #next = 0;
  #time = 0;
  cancelled = 0;
  request = (callback: FrameRequestCallback) => {
    this.#asked.set(++this.#next, callback);
    return this.#next;
  };
  cancel = (asked: number) => {
    if (this.#asked.delete(asked)) this.cancelled++;
  };
  get pending(): number {
    return this.#asked.size;
  }
  draw(): void {
    const due = [...this.#asked.values()];
    this.#asked.clear();
    this.#time += 16;
    for (const callback of due) callback(this.#time);
  }
}

describe("a text", () => {
  test("is written when it says something else, and left alone when it says the same", () => {
    let written = 0;
    let said = "64 GB";
    const reading = {
      get textContent() {
        return said;
      },
      set textContent(text) {
        written++;
        said = text;
      },
    };
    writeText(reading, "64 GB");
    expect(written).toBe(0);
    writeText(reading, "32 GB");
    expect([written, said]).toEqual([1, "32 GB"]);
  });
});

describe("a frame loop", () => {
  const frames = new Frames();
  const browser = {
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
  };
  Object.assign(globalThis, {
    requestAnimationFrame: frames.request,
    cancelAnimationFrame: frames.cancel,
  });
  afterAll(() => Object.assign(globalThis, browser));

  test("draws while seen, stops when not, and stops for good when its life ends", () => {
    const life = new AbortController();
    let drawn = 0;
    const seenNow = frameLoop(() => drawn++, life.signal);
    frames.draw();
    expect(drawn).toBe(0);
    seenNow(true);
    frames.draw();
    frames.draw();
    expect(drawn).toBe(2);
    seenNow(false);
    frames.draw();
    frames.draw();
    expect(drawn).toBe(3);
    seenNow(true);
    expect(frames.pending).toBe(1);
    life.abort(stopped());
    expect([frames.pending, frames.cancelled]).toEqual([0, 1]);
    seenNow(true);
    wish.turn(true);
    wish.turn(false);
    frames.draw();
    expect([drawn, frames.pending]).toEqual([3, 0]);
  });

  test("asks for no frame once its life has ended, even if none was pending when it ended", () => {
    const life = new AbortController();
    let drawn = 0;
    const seenNow = frameLoop(() => drawn++, life.signal);
    life.abort(stopped());
    seenNow(true);
    frames.draw();
    expect([drawn, frames.pending]).toEqual([0, 0]);
  });

  test("draws nothing for who asks for less movement, and again when the wish goes", () => {
    const life = new AbortController();
    let drawn = 0;
    const seenNow = frameLoop(() => drawn++, life.signal);
    wish.turn(true);
    seenNow(true);
    frames.draw();
    expect(drawn).toBe(0);
    wish.turn(false);
    frames.draw();
    expect(drawn).toBe(1);
    life.abort(stopped());
  });
});

describe("a sequence", () => {
  test("gives each part one beat, and LINE_BEATS more at each new line", () => {
    const parts = [0, 0, 1, 1, 2].map((line, index) => ({ line, name: `part ${index}` }));
    const placed = inSequence(parts);
    expect(placed.map(({ order }) => order)).toEqual([
      0,
      1,
      2 + LINE_BEATS,
      3 + LINE_BEATS,
      4 + 2 * LINE_BEATS,
    ]);
    expect(LINE_BEATS).toBeGreaterThan(0);
    expect(placed.map(({ name }) => name)).toEqual(parts.map(({ name }) => name));
  });
});

describe("the waves of a reel", () => {
  test("take the level they are given, and grow with how far it moved", () => {
    const still = flow({ level: 0.3, energy: 0 }, 0.3, 0.016);
    const moved = flow({ level: 0.3, energy: 0 }, 0.4, 0.016);
    expect([still.level, still.energy, moved.level]).toEqual([0.3, 0, 0.4]);
    expect(moved.energy).toBeGreaterThan(flow({ level: 0.3, energy: 0 }, 0.35, 0.016).energy);
  });

  test("calm down by time alone, at rest after calmIn", () => {
    const energy = 0.2;
    const later = flow({ level: 1, energy }, 1, calmIn(energy) / MS_PER_SECOND);
    expect(later.energy).toBeCloseTo(AT_REST, 9);
    expect(calmIn(energy)).toBeGreaterThan(calmIn(energy / 2));
    expect(calmIn(0)).toBe(0);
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
