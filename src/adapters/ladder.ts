import { type Ladder, mayAnswer } from "../domain/end-of-place.ts";

const RECHECK = 100;
const NEVER = new Promise<never>(() => {});

/** What a job holds, as one kind of job knows it: a session, a process tree. */
export interface Held {
  /** Notes what the job holds, and says how many of its processes are left. Throws `NoAnswer` when the system does not tell. */
  left(): number;
  /** Gives the signal to the command alone, as it would have reached it without a wrapper. */
  reach(signal: NodeJS.Signals): void;
  /** Gives the signal to every process that is left. */
  signal(name: "SIGTERM" | "SIGKILL"): void;
}

/**
 * The one stop of a job. What it holds is noted before the first signal and looked at again all along,
 * since the first signal may end the process that started the others. Then: the signal that was asked
 * for, a moment to answer it (INT, HUP; it ends when nothing is left or the command has ended, and what
 * the command left gets TERM at once), TERM, the grace, KILL. A TERM asked for is the TERM of the ladder.
 */
export async function endOf(
  held: Held,
  { answer, grace }: Ladder,
  asked?: NodeJS.Signals,
  exited: Promise<unknown> = NEVER,
): Promise<void> {
  held.left();
  if (asked !== undefined && mayAnswer(asked)) {
    held.reach(asked);
    await waitWhile(() => held.left() > 0, answer, exited);
  }
  held.signal("SIGTERM");
  await waitWhile(() => held.left() > 0, grace);
  held.signal("SIGKILL");
}

/** Looks again every moment, and stops at the time, when `going` says no, or when `ended` settles. */
async function waitWhile(going: () => boolean, ms: number, ended: Promise<unknown> = NEVER) {
  let over = false;
  ended.then(() => {
    over = true;
  });
  for (const deadline = Date.now() + ms; !over && Date.now() < deadline && going(); ) {
    await Promise.race([Bun.sleep(RECHECK), ended]);
  }
}
