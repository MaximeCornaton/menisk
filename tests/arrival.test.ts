import { afterAll, afterEach, beforeEach, describe, expect, jest, test } from "bun:test";
import { AT_REST, calmIn, type Drawing, flow, levelAlong, waterOf } from "../site/draw/liquid.ts";

import { appear, arrive, inSequence, LINE_BEATS, type Part } from "../site/kit/arrival.ts";
import { comingTogether, land, WAYS, widen } from "../site/kit/coming.ts";
import { frameLoop, writeText } from "../site/kit/dom.ts";
import { onEnd, type Rendering, renderings, wait } from "../site/kit/lifetime.ts";
import { PLACE } from "../site/kit/motion.ts";
import { fillReel, type Reel, type Roll } from "../site/kit/reel.ts";
import type { ScriptState } from "../site/kit/script.ts";
import { set } from "../site/kit/svg.ts";

import { type Beam, weigh, weighingOf } from "../site/sections/balance.ts";
import { AMOUNTS, climb, ON_THE_REEL, type Pace } from "../site/sections/climb.ts";
import { SECOND } from "../src/domain/units.ts";
import { installWish, wish } from "./wish.ts";

installWish();
const page = { document: globalThis.document };
let state: ScriptState;
beforeEach(() => {
  wish.turn(false);
  state = "coming";
  Object.assign(globalThis, { document: { documentElement: { getAttribute: () => state } } });
});
afterAll(() => void Object.assign(globalThis, page));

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

  test("does not move when the script is late: its reader sees the page already", () => {
    state = "settled";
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

  test("of what is new in a page already drawn moves, even if its script was late, unless less is asked for", async () => {
    state = "settled";
    const { part, seen } = partOf(() => Promise.resolve());
    appear(part, rendering().life);
    await settled();
    expect([seen.plays, seen.ends]).toEqual([1, 1]);
    wish.turn(true);
    appear(part, rendering().life);
    expect([seen.plays, seen.ends]).toEqual([1, 2]);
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

describe("what comes in on the screen", () => {
  /** A length of the theme that is read as a time too. */
  const LINE = "37%";
  /** What the theme says of the tokens a test names; of any other, LINE. */
  let theme: Record<string, string> = {};
  const browser = {
    document: globalThis.document,
    getComputedStyle: globalThis.getComputedStyle,
  };
  beforeEach(() => {
    theme = {};
    Object.assign(globalThis, {
      document: { documentElement: {} },
      getComputedStyle: () => ({
        getPropertyValue: (token: string) => ` ${theme[token] ?? LINE} `,
      }),
    });
  });
  afterEach(() => void Object.assign(globalThis, browser));

  /** A part of a page that keeps how it was moved. */
  function moved() {
    const ways: Keyframe[][] = [];
    const timings: KeyframeAnimationOptions[] = [];
    const acts: string[] = [];
    const animation = {
      pause: () => acts.push("pause"),
      play: () => acts.push("play"),
      cancel() {},
      finished: Promise.resolve(),
    };
    const part = {
      animate(way: Keyframe[], timing: KeyframeAnimationOptions) {
        ways.push(way);
        timings.push(timing);
        return animation;
      },
    };
    return { part, ways, timings, acts };
  }

  // It starts on a line of the window, which anything reaches; a part of a tall section might never be on the screen.
  test("is told to be there on a line of the window drawn by the theme, never by a part of itself", async () => {
    const told: IntersectionObserverInit[] = [];
    const sight = (how: IntersectionObserverInit) => {
      told.push(how);
      return Promise.resolve();
    };
    await comingTogether(sight, []).play(new AbortController().signal);
    expect(told).toEqual([{ rootMargin: `0px 0px -${LINE} 0px` }]);
  });

  test("comes each its own way, to where the page puts it", async () => {
    const [one, other] = [moved(), moved()];
    await comingTogether(
      () => Promise.resolve(),
      [
        [one.part, "left"],
        [other.part, "below"],
      ],
    ).play(new AbortController().signal);
    expect([one.ways, other.ways]).toEqual([[WAYS.left], [WAYS.below]]);
    // An end written here would undo the place a stylesheet gives the part, for as long as it moves.
    for (const way of Object.values(WAYS)) expect(way.map(({ offset }) => offset)).toEqual([0]);
  });

  test("comes from the side its way names", () => {
    const placeOf = (way: keyof typeof WAYS) => WAYS[way].map(({ translate }) => translate);
    expect(placeOf("left")).toEqual(["calc(-1 * var(--from-side)) 0"]);
    expect(placeOf("right")).toEqual(["var(--from-side) 0"]);
    expect(placeOf("above")).toEqual(["0 calc(-1 * var(--from-above))"]);
    expect(placeOf("below")).toEqual(["0 var(--from-below)"]);
    expect(placeOf("near")).toEqual(["0 calc(-1 * var(--from-near))"]);
  });

  test("lands at once when it is new in a picture already drawn, one part after the other", () => {
    theme = { "--stagger": "80ms" };
    const [one, other] = [moved(), moved()];
    land(new AbortController().signal, [one.part, other.part]);
    expect([one.ways, other.ways]).toEqual([[WAYS.near], [WAYS.near]]);
    expect([one, other].map(({ timings }) => timings.map(({ delay }) => delay))).toEqual([
      [0],
      [80],
    ]);
  });

  // The width of a part of a bar says how much memory a command takes.
  test("widens in a bar already drawn with the settling it closes with, every part at once", () => {
    theme = { "--settle-time": "0.5s", "--ease-soft": "soft" };
    const [one, other] = [moved(), moved()];
    widen(new AbortController().signal, [one.part, other.part]);
    for (const { ways, timings } of [one, other]) {
      expect(ways).toEqual([[{ offset: 0, width: "0" }]]);
      expect(timings).toEqual([{ duration: 500, easing: "soft" }]);
    }
  });

  test("waits where it comes from until it is seen, then plays", async () => {
    const { part, acts } = moved();
    const sight = Promise.withResolvers<void>();
    const over = comingTogether(() => sight.promise, [[part, "left"]]).play(
      new AbortController().signal,
    );
    await settled();
    expect(acts).toEqual(["pause"]);
    sight.resolve();
    await over;
    expect(acts).toEqual(["pause", "play"]);
  });
});

describe("a rendering", () => {
  test("ends the one before it, and only the first is the first", () => {
    const next = renderings();
    const first = next();
    const second = next();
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
  let frames: Frames;
  const browser = {
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
  };
  // Each test has frames of its own: what one leaves asked or cancelled is not counted in the next.
  beforeEach(() => {
    frames = new Frames();
    Object.assign(globalThis, {
      requestAnimationFrame: frames.request,
      cancelAnimationFrame: frames.cancel,
    });
  });
  afterEach(() => Object.assign(globalThis, browser));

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
    const later = flow({ level: 1, energy }, 1, calmIn(energy) / SECOND);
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

/** Under fake timers: lets the promise chains that are due settle, without letting time go. */
async function flushed(): Promise<void> {
  for (let tick = 0; tick < CHAIN_DEPTH; tick++) await Promise.resolve();
}
/** A frame of a screen that draws 60 a second. */
const FRAME = SECOND / 60;
/** More turns of the microtask queue than any chain of these tests takes between two timers. */
const CHAIN_DEPTH = 20;
/** Under fake timers: lets `ms` go by one millisecond at a time, every chain settling as it would. */
async function elapse(ms: number): Promise<void> {
  for (let step = 0; step < ms; step++) {
    jest.advanceTimersByTime(1);
    await flushed();
  }
}

describe("an attribute of a drawing", () => {
  test("is written when it changes, and left alone when it says the same", () => {
    const attributes = new Map<string, string>();
    let writes = 0;
    const element = {
      getAttribute: (name: string) => attributes.get(name) ?? null,
      setAttribute: (name: string, value: string) => {
        writes++;
        attributes.set(name, value);
      },
    };
    set(element, { x: 1, fill: "red" });
    set(element, { x: 1, fill: "red" });
    expect(writes).toBe(2);
    set(element, { x: 2, fill: "red" });
    expect([writes, attributes.get("x")]).toEqual([3, "2"]);
  });
});

describe("a reel", () => {
  /** What a reel needs of a value, as the page keeps it: the attributes it was given, and its place. */
  const valueAt = () => {
    const attributes = new Map<string, string>();
    const styles = new Map<string, string | null>();
    return {
      attributes,
      styles,
      setAttribute: (name: string, value: string) => {
        attributes.set(name, value);
      },
      removeAttribute: (name: string) => {
        attributes.delete(name);
      },
      style: {
        setProperty: (name: string, value: string | null) => {
          styles.set(name, value);
        },
      },
    };
  };
  const hiddenOf = (values: ReturnType<typeof valueAt>[]) =>
    values.map(({ attributes }) => attributes.get("aria-hidden"));
  const filled = (turning: Roll<ReturnType<typeof valueAt>>["animate"]) => {
    const values = [valueAt(), valueAt(), valueAt()];
    for (const value of values) value.setAttribute("aria-hidden", "true");
    let held: typeof values = [];
    const roll = {
      replaceChildren: (...shown: typeof values) => {
        held = shown;
      },
      animate: turning,
    };
    const reel = fillReel(roll, values);
    expect(held).toEqual(values);
    return { reel, values };
  };

  test("stands at rest on its first value, the one a reader of the page hears", () => {
    const { reel, values } = filled(() => {
      throw new Error("a reel at rest does not turn");
    });
    expect(reel.position()).toBe(0);
    expect(values.map(({ styles }) => styles.get(PLACE))).toEqual(["0", "1", "2"]);
    expect(hiddenOf(values)).toEqual([undefined, "true", "true"]);
  });

  test("is heard on the value it stands on once a turn ends, not before", async () => {
    let end: () => void = () => {};
    const { reel, values } = filled(() => ({
      cancel: () => {},
      effect: null,
      finished: new Promise<void>((done) => {
        end = done;
      }),
    }));
    const turned = reel.turn(2, { duration: 1 }, new AbortController().signal);
    expect(hiddenOf(values)).toEqual([undefined, "true", "true"]);
    end();
    await turned;
    expect(hiddenOf(values)).toEqual(["true", "true", undefined]);
  });
});

describe("the water of a reel", () => {
  afterEach(() => jest.useRealTimers());

  test("is drawn in the values that can show only, within one place of where the reel stands", () => {
    const drawn: number[] = [];
    const drawings = [0, 1, 2, 3, 4].map(
      (place): Drawing =>
        () =>
          drawn.push(place),
    );
    let at = 2;
    const water = waterOf({ position: () => at }, drawings, (position) => position);
    expect(drawn).toEqual([1, 2, 3]);
    drawn.length = 0;
    at = 0;
    water.frame(FRAME);
    expect(drawn).toEqual([0, 1]);
  });

  test("calms down by time alone: with no frame drawn, the time to the calm goes down as time goes", () => {
    jest.useFakeTimers();
    let at = 0;
    const water = waterOf({ position: () => at }, [], (position) => position);
    expect(water.calmIn()).toBe(0);
    at = 1;
    water.frame(FRAME);
    const calm = water.calmIn();
    expect(calm).toBeCloseTo(calmIn(flow({ level: 0, energy: 0 }, 1, FRAME / SECOND).energy));
    const gone = calm / 2;
    jest.advanceTimersByTime(gone);
    expect(water.calmIn()).toBeCloseTo(calm - gone);
    jest.advanceTimersByTime(calm);
    expect(water.calmIn()).toBe(0);
  });
});

describe("the climb of the hero", () => {
  afterEach(() => jest.useRealTimers());

  test("turns through every amount in order, then ends once the title has risen and the water is calm", async () => {
    jest.useFakeTimers();
    const signal = new AbortController().signal;
    const start = performance.now();
    let at = 0;
    const stood: { place: number; at: number }[] = [];
    const reel: Reel = {
      position: () => at,
      turn: async (to, { delay = 0, duration = 0 }, life) => {
        await wait(Number(delay) + Number(duration), life);
        at = to;
        stood.push({ place: to, at: performance.now() - start });
      },
    };
    // The spin stands at 100 + 1000 ms, each later turn one beat and one turn after: 1450, 1800, 2150. The title has
    // risen at 2500, and the water is calm 400 ms later.
    const pace: Pace = { spin: { delay: 100, duration: 1000 }, turn: { duration: 300 }, beat: 50 };
    const risen = wait(2500, signal);
    let ended: number | undefined;
    void climb(reel, { calmIn: () => 400 }, () => risen, pace, signal).then(() => {
      ended = performance.now() - start;
    });
    await elapse(2899);
    expect(ended).toBeUndefined();
    await elapse(1);
    expect(ended).toBe(2900);
    expect(stood.map(({ place }) => ON_THE_REEL[place])).toEqual(AMOUNTS);
    expect(stood.map(({ at }) => at)).toEqual([1100, 1450, 1800, 2150]);
  });
});

describe("the weighing of the balance", () => {
  afterEach(() => jest.useRealTimers());
  const sides = [[{ memory: 1, lands: 100 }], [{ memory: 3, lands: 200 }]] as const;

  test("leans towards the heavier side once its cubes have landed, and knows when it is at rest", () => {
    const { wantedAt, rest } = weighingOf(sides, 4);
    expect(wantedAt(0)).toBe(0);
    expect(wantedAt(150)).toBeLessThan(0);
    expect(wantedAt(Number.POSITIVE_INFINITY)).toBeGreaterThan(0);
    expect(rest.time).toBeGreaterThan(200);
    expect(rest.lean).toBeCloseTo(wantedAt(Number.POSITIVE_INFINITY), 1);
  });

  for (const framesDrawn of [0, 30])
    test(`comes to rest at the time it knows, by time alone (${framesDrawn} frames drawn)`, async () => {
      jest.useFakeTimers();
      const weighing = weighingOf(sides, 4);
      const painted: Beam[] = [];
      let frame: ((elapsed: number) => void) | undefined;
      // Whether it has ended, not what the clock says then: a fake clock does not say when a chain that follows a
      // timer is run.
      let ended = false;
      void weigh(
        weighing,
        (beam) => painted.push(beam),
        (each) => {
          frame = each;
        },
        new AbortController().signal,
      ).then(() => {
        ended = true;
      });
      for (let drawn = 0; drawn < framesDrawn; drawn++) frame?.(FRAME);
      // Its frames move the beam as the cubes land; with none drawn, nothing is painted.
      expect(painted.length).toBe(framesDrawn);
      expect(painted.some(({ lean }) => lean !== 0)).toBe(framesDrawn > 0);
      jest.advanceTimersByTime(weighing.rest.time - 1);
      await flushed();
      expect(ended).toBe(false);
      jest.advanceTimersByTime(1);
      await flushed();
      expect(ended).toBe(true);
    });
});
