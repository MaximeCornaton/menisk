import { levelAlong, type Mark } from "../draw/liquid.ts";
import { wait } from "../kit/lifetime.ts";
import type { Reel, Turning } from "../kit/reel.ts";

/** The amounts the title climbs through as it comes in, each with the level of water it lands with (1 reaches the top
    of the digits): the first one fills as the reel stops on it, the later ones as they turn in; the last one stays. */
const FIRST = { memory: 8, level: 0.35 };
export const LAST = { memory: 64, level: 1.08 };
const LATER = [{ memory: 16, level: 0.6 }, { memory: 32, level: 0.85 }, LAST];
export const AMOUNTS = [FIRST, ...LATER];
/** Before the first amount, the water is all but gone. */
const EMPTY = 0.08;
/** Before it stops on the first amount, the reel spins this many times past the others, from the last one: the title
    shows where it will end before it moves. */
const SPIN_ROUNDS = 2;
const SPIN = Array.from({ length: SPIN_ROUNDS }, () => [LAST, ...LATER.slice(0, -1)]).flat();
/** What the reel holds: the spin, then the amounts. */
export const ON_THE_REEL = [...SPIN, ...AMOUNTS];
/** Where an amount stands on the reel, past the spin (which shows the same amounts on the way). */
const placeOf = (amount: (typeof AMOUNTS)[number]): number => ON_THE_REEL.lastIndexOf(amount);
/** The level of the water along the reel: empty where it starts, then each amount's own level the moment the reel
    stands on it. */
export const LEVELS = levelAlong(
  [0, EMPTY],
  ...AMOUNTS.map((amount): Mark => [placeOf(amount), amount.level]),
);

/** How the climb moves: the spin to the first amount, each later turn, and the beat between two turns. */
export interface Pace {
  spin: Turning;
  turn: Turning;
  beat: number;
}

/**
 * The amount of the title climbs (the owner's pick, variant F, 21 Dec): its reel spins past the other amounts and
 * stops on 8 GB as the water fills it; then 16, 32 and 64 GB turn in, one beat apart. It ends once the rest of the
 * title has risen and the waves of its water are calm, by time alone: off the screen, where no frame is drawn, it still
 * ends. Swapping the choreography is swapping this function.
 */
export async function climb(
  reel: Reel,
  water: { calmIn: () => number },
  risen: () => Promise<void>,
  pace: Pace,
  signal: AbortSignal,
): Promise<void> {
  await reel.turn(placeOf(FIRST), pace.spin, signal);
  for (const amount of LATER) {
    await wait(pace.beat, signal);
    await reel.turn(placeOf(amount), pace.turn, signal);
  }
  await risen();
  await wait(water.calmIn(), signal);
}
