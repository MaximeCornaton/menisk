import { type Clock, clock } from "../adapters/clock.ts";
import { appOf, leavingPrograms, memoryOfThese } from "../adapters/processes.ts";
import { elapsedHere } from "../domain/awake.ts";
import { isStuck, type Leaving, LONGEST_REPORT, leavingAt } from "../domain/stuck.ts";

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
  const look = () => {
    const at = now();
    leaving = leavingAt(leaving, leavingPrograms(), at);
    return told(leaving.filter((one) => isStuck(one, at)));
  };
  look();
  return { look, suspected: () => told(leaving) !== undefined };
}

/** For an answer printed once: it waits only when what is on its way out now is worth it. */
export async function stuckPrograms(time: Time = REAL_TIME): Promise<StuckPrograms | undefined> {
  const watch = watchStuckPrograms(time);
  if (!watch.suspected()) return undefined;
  // A pause may end a little early, and the look would then find nothing old enough.
  const start = time.now();
  for (let waited = 0; waited < LONGEST_REPORT; waited = elapsedHere(start, time.now()))
    await time.pause(LONGEST_REPORT - waited);
  return watch.look();
}
