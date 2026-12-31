import { clock } from "../adapters/clock.ts";
import type { Acts, Attempt, RecordedName } from "../domain/acts.ts";
import { type Reading, spanBetween } from "../domain/awake.ts";
import { succeeded } from "../domain/exit-codes.ts";
import { outcomeOf, seenPeak, teaches } from "../domain/history.ts";
import type { ProcessIdentity } from "../domain/processes.ts";
import type { JobFacts, Remembered, StoredQueue } from "../domain/stored-queue.ts";
import type { Task } from "../domain/task.ts";
import type { Content, ContentReader } from "./content-reader.ts";
import { recorded } from "./not-recorded.ts";
import type { Started } from "./poll.ts";
import { rememberIn } from "./remember.ts";
import type { Supervised } from "./supervise.ts";
import { whileBusy } from "./while-busy.ts";

/** What of the queue the first write of an end takes: the place given back and what the run showed. */
type SettleStore = Pick<StoredQueue, "writeAct" | "jobs" | "runs" | "passes">;
/** What the two writes of an end take: that one, then the history. */
export type EndStore = SettleStore & Pick<StoredQueue, "history">;

/** What the end of a run is told of it. */
export interface EndedRun extends Omit<Settled, "pass"> {
  /** The files the run arrived with, or read again before a pass answered; none when a pass is not kept. */
  content: Content | undefined;
  readContent: ContentReader;
  /** The history of the run; none for a job inside another, which holds no place. */
  history: Remembered | undefined;
}

/**
 * The end of a run, the one entry point of the act `end`: the two writes (the place given back with what the run
 * showed, then its history) are one act, so that its budget is theirs together and the history never waits for
 * longer than what the run itself left of it. The command has run: whatever the queue does, its result is the one
 * the caller gets.
 */
export async function endRun(
  { store, say, acts }: { store: EndStore; say: (text: string) => void; acts: Acts<RecordedName> },
  { run, task, result, content, readContent, history }: EndedRun,
): Promise<void> {
  await acts.run("end", async (act) => {
    await recorded(say, async () => {
      // Files changed during the wait or the run: the pass says nothing of what was asked.
      const proven =
        hasPassed(result) && content !== undefined && (await readContent())?.key === content.key;
      const pass = content && { key: content.key, proven };
      await whileBusy(act, (attempt) => settleRun(store, attempt, { run, task, result, pass }));
    });
    if (history !== undefined) await rememberIn(act, store, history, say);
  });
}

export function remembered(
  job: Pick<JobFacts, "task" | "session" | "class" | "queuedAt" | "queuedAwake">,
  turn: Pick<Started, "lane" | "cost" | "started" | "pressure">,
  result: Supervised,
  ended: Reading,
): Remembered {
  return {
    task: job.task,
    session: job.session,
    class: job.class,
    lane: turn.lane,
    outcome: outcomeOf(result),
    waited: spanBetween({ wall: job.queuedAt, awake: job.queuedAwake }, turn.started),
    ran: spanBetween(turn.started, ended),
    peak: seenPeak(result.peak),
    // From the same start as `ran`, so the two are read one against the other.
    peakedAwake: result.peakedAt ? spanBetween(turn.started, result.peakedAt).awake : null,
    estimate: turn.cost,
    processor: result.processor ?? null,
    strain: result.strain,
    pressureAtStart: turn.pressure,
  };
}

const hasPassed = (result: Supervised) =>
  result.end === "exited" && succeeded(result.status.status);
const hasFailed = (result: Supervised) =>
  result.end === "exited" && !succeeded(result.status.status);

/** What a finished run leaves in the queue. */
interface Settled {
  /** The run whose row gave it its place, none for a job that had none. */
  run: ProcessIdentity | undefined;
  task: Task;
  result: Supervised;
  /** What a pass of it would prove, undefined when a pass is not kept; `proven` when it passed on the files of its turn (the ones it arrived with, or read again before a pass answered). */
  pass: { key: string; proven: boolean } | undefined;
}

/**
 * In one transaction, the place is given back and what the run showed is kept: what it used (only of an end that
 * `teaches`: a runaway or a stop does not), whether that is what it needs (`Run.showsNeed`), and the pass of its
 * content. A run whose stop left something does not end its place: it keeps it with its stop written, whatever was
 * written during the stop, and the sweeps end it.
 */
export function settleRun(
  store: SettleStore,
  attempt: Attempt,
  { run, task, result, pass }: Settled,
): void {
  const peak = seenPeak(result.peak);
  store.writeAct(attempt, () => {
    if (run) {
      if (result.left) store.jobs.keepStop(run, result.left);
      else store.jobs.leave(run);
    }
    if (teaches(result) && peak !== null)
      store.runs.saveRun(task, { peak, showsNeed: hasPassed(result) && result.complete });
    if (pass?.proven) store.passes.savePass(pass.key, clock.now().wall);
    if (pass && hasFailed(result)) store.passes.forgetPass(pass.key);
  });
}
