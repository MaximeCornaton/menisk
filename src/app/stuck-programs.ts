import { type Clock, clock } from "../adapters/clock.ts";
import { appOf, leavingPrograms, memoryOfThese } from "../adapters/processes.ts";
import { elapsedHere, type Reading } from "../domain/awake.ts";
import { isStuck, type Leaving, LONGEST_REPORT, LOOK_AGAIN, leavingAt } from "../domain/stuck.ts";

/** Programs that ended and that the system still keeps, with their memory. */
export interface StuckPrograms {
  programs: number;
  /** GB they hold. */
  used: number;
  /** Whether `used` is all of it: else it is a minimum. */
  usedComplete: boolean;
  /** The applications they were started from, which free them all when they quit: empty when one of them has none. */
  apps: readonly string[];
}

/** GB under which they are not worth a word. */
const WORTH_TELLING = 1;

/** What tells the time and waits, given by a test. */
export interface Time extends Pick<Clock, "now"> {
  pause(ms: number): Promise<unknown>;
}
const REAL_TIME: Time = { now: () => clock.now(), pause: Bun.sleep };

function told(programs: readonly Leaving[]): StuckPrograms | undefined {
  const pids = programs.map(({ pid }) => pid);
  const { gb, complete } = memoryOfThese(pids);
  if (gb < WORTH_TELLING) return undefined;
  const apps = pids.map(appOf);
  const named = apps.filter((app) => app !== undefined);
  return {
    programs: pids.length,
    used: gb,
    usedComplete: complete,
    apps: named.length === apps.length ? [...new Set(named)].sort() : [],
  };
}

/** For a screen that looks again and again: what is stuck is told once it was seen for long enough. */
export function watchStuckPrograms({ now }: Pick<Time, "now"> = REAL_TIME) {
  let leaving: Leaving[] = [];
  const lookAt = (at: Reading) => {
    leaving = leavingAt(leaving, leavingPrograms(), at);
    return told(leaving.filter((one) => isStuck(one, at)));
  };
  const first = now();
  lookAt(first);
  return {
    look: () => lookAt(now()),
    /** Whether those of the first look, the only ones that a wait begun then can see stuck, are still worth a word. */
    awaited: () => told(leaving.filter(({ since }) => since === first)) !== undefined,
  };
}

/** For an answer printed once: it waits only while what was on its way out when it came is worth it. */
export async function stuckPrograms(time: Time = REAL_TIME): Promise<StuckPrograms | undefined> {
  const watch = watchStuckPrograms(time);
  const start = time.now();
  let found: StuckPrograms | undefined;
  // The time is read, not counted: a pause may end a little early, and the look would then find nothing old enough.
  for (let waited = 0; waited < LONGEST_REPORT && watch.awaited(); ) {
    await time.pause(Math.min(LOOK_AGAIN, LONGEST_REPORT - waited));
    // Read before the look, so that the look that ends the wait is at least as late.
    waited = elapsedHere(start, time.now());
    found = watch.look();
  }
  return found;
}
