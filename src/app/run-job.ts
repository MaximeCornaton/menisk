import { clock } from "../adapters/clock.ts";
import { readCeiling, readPressure } from "../adapters/machine.ts";
import { Busy } from "../adapters/no-answer.ts";
import {
  canEnter,
  enterContainers,
  hasTerminal,
  identityOf,
  keepAwake,
  launch,
  leaveCrashHandler,
  startInContainer,
  thisProcess,
} from "../adapters/processes.ts";
import type { JobFacts, QueueStore, Remembered } from "../adapters/queue-store.ts";
import type { Attempt } from "../domain/acts.ts";
import { type Reading, spanBetween } from "../domain/awake.ts";
import type { NormalLine } from "../domain/command-line.ts";
import { type Contained, NoContainer, type Running } from "../domain/container.ts";
import { type Digest, unkeyed } from "../domain/digest.ts";
import { PATIENCE } from "../domain/end-of-place.ts";
import { succeeded } from "../domain/exit-codes.ts";
import type { RunEnding } from "../domain/exits.ts";
import { measured, outcomeOf, teaches } from "../domain/history.ts";
import { marked, markOf } from "../domain/job-mark.ts";
import { memoryWatch } from "../domain/memory-watch.ts";
import { NOT_COMPARED } from "../domain/pass.ts";
import type { ProcessIdentity } from "../domain/processes.ts";
import { isRefused, type Rule } from "../domain/rule.ts";
import { NO_RECORD } from "../domain/stop-record.ts";
import type { ShownLine, Task } from "../domain/task.ts";
import { MINUTE, SECOND } from "../domain/units.ts";
import { type Environment, limitedCommand, limitedEnvironment } from "../domain/workers.ts";
import { type Arrival, enterQueue, type Identity } from "./arrival.ts";
import { type Beside, type Inside, orBeside, type Stopped } from "./beside.ts";
import { type Content, type ContentReader, contentReader } from "./content-reader.ts";
import { ownRun } from "./job-mark.ts";
import { type JudgedCommand, judgedCommand, namedCommand } from "./known-command.ts";
import { leaveQueue } from "./leave-queue.ts";
import { lineOf } from "./line-of.ts";
import { pausesUntil } from "./next-poll.ts";
import { notRecorded } from "./not-recorded.ts";
import { rememberIn } from "./remember.ts";
import { stopRecordOf } from "./stop-record.ts";
import { type Supervised, type Supervision, supervise } from "./supervise.ts";
import { type Turn, type Waiting, waitForTurn } from "./wait-for-turn.ts";
import { whileBusy } from "./while-busy.ts";

type Started = Extract<Turn, { outcome: "started" }>;

export interface JobRequest {
  command: readonly string[];
  folder: string;
  env: Environment;
  session: number;
  priority: boolean;
  allowRefused: boolean;
  /** Runs even when a pass is kept. */
  fresh: boolean;
  /** GB, in place of the estimate. */
  cost: number | undefined;
  /** Minutes, in place of the limit of its rule. */
  timeout: number | undefined;
}

export interface Queue extends Waiting {
  rules: readonly Rule[];
  /** What stands for a value that is never kept: the secrets of a line are hidden by it before the store sees them. */
  digest: Digest;
  /** The figures of a line, in the units of whoever reads it. */
  units: {
    minutes: (minutes: number) => string;
    size: (gb: number) => string;
  };
}

/** Runs a command when the machine has room for it, and gives how it ended. */
export async function runJob(request: JobRequest, queue: Queue): Promise<RunEnding> {
  const { command, env } = request;
  const { stopped, say } = queue;
  // Before anything is started, `judgedCommand` included: some systems must join the job's container first.
  enterContainers();
  // Before anything too: what is started after inherits it.
  leaveCrashHandler();
  const normal = lineOf(command);
  const judged = await judgedCommand(normal, request.folder, queue.rules);
  const { rule } = judged;
  if (isRefused(rule, request.allowRefused)) {
    say(`refused, ${rule.why}`);
    return "forThePerson";
  }
  // A first reading of the clock says whether the awake clock answers. Said once for this run: a clock that cannot be
  // read is kept so for the life of the process, which cannot know whether another run said it. The times and the
  // sweeps then count the sleep, as before. The limit of this run falls back to the timer of the process, which counts
  // the sleep on Linux and not on macOS, so the line does not claim it.
  clock.now();
  if (clock.unread)
    say(`${clock.unread}, so the times and the sweeps count the sleep of the machine`);
  // Held from here to the end of this process: its arrival, its wait, its run, and its last messages until they are read.
  keepAwake(process.pid);
  const limit = request.timeout ?? rule.timeout;
  const taken = await takeTurn(request, queue, normal, judged, limit);
  const { turn, shown } = taken;
  // Whenever the stop was asked, nothing is started after it. A place just taken leaves with this process.
  if (turn.outcome === "stopped" || (await pausesUntil(stopped).now())) return "stopped";
  if (turn.outcome === "passed") {
    say(
      `already passed on this content (${turn.content.name}), not run again; ${NOT_COMPARED} (--fresh runs it)`,
    );
    return "passed";
  }
  if (turn.outcome === "beside") say(`${turn.reason}, so the command runs beside the queue`);

  const { capacity } = turn;
  const limited = capacity ? limitedEnvironment(env, capacity) : env;
  // A job inside another has no place of its own: it keeps the mark it has, and stays in its parent's container.
  const takesPlace = turn.outcome !== "inside";
  const placed =
    taken.outcome === "queued" && turn.outcome === "started"
      ? { id: turn.id, startedAt: turn.started.wall, job: taken.job }
      : undefined;
  const environment = takesPlace ? marked(limited, { run: ownRun(), id: placed?.id }) : limited;
  const argv = capacity ? limitedCommand(normal, capacity) : [...normal.raw];
  // The ceiling is read here, when the watch is made, before the command starts.
  const watch = memoryWatch({ ceiling: readCeiling, pressure: readPressure });
  const followed = follow(
    { argv, env: environment, folder: request.folder, contained: takesPlace },
    placed,
    queue,
    {
      limit,
      stopped,
      say,
      watch,
      record: placed ? stopRecordOf(queue.store, queue.acts, placed.job) : NO_RECORD,
    },
  );
  const leaving =
    turn.outcome === "beside" && turn.queuedAs !== undefined
      ? leaveQueue(queue, turn.queuedAs, followed)
      : undefined;
  const result = await followed;
  if (result === undefined) return "catchAll";
  const ended = clock.now();
  await leaving;
  if (taken.outcome === "queued") {
    const { task, readContent, job } = taken;
    await endRun(queue, {
      run: placed?.job,
      task,
      result,
      // What the turn is about: the files it arrived with, or that it read again before a pass answered.
      content: taken.turn.content,
      readContent,
      history: turn.outcome === "started" ? remembered(job, turn, result, ended) : undefined,
    });
  }
  return exitOf(result, queue, limit, shown, placed !== undefined);
}

/** What a run that reached the queue goes on with. */
interface Queued extends Pick<Arrival, "job"> {
  outcome: "queued";
  task: Task;
  shown: ShownLine;
  readContent: ContentReader;
  turn: Exclude<Turn, Beside | Stopped>;
}

/** A run that keeps nothing in the queue: beside it, inside a job while it cannot be read, or stopped. */
interface Unqueued {
  outcome: "unqueued";
  shown: ShownLine;
  turn: Inside | (Beside & { queuedAs: ProcessIdentity | undefined }) | Stopped;
}

/**
 * Names the command for the store, arrives in the queue and waits for the turn: everything that needs the queue, and
 * the key that stands with it, so that each asks through `orBeside`.
 */
async function takeTurn(
  request: JobRequest,
  queue: Queue,
  line: NormalLine,
  { rule, ofWrapper, location, checks }: JudgedCommand,
  limit: number,
): Promise<Queued | Unqueued> {
  const parent = markOf(request.env);
  /** Shown as a command with no key is: what reads it is not a store. */
  const unqueued = (turn: Unqueued["turn"]): Unqueued => ({
    outcome: "unqueued",
    shown: namedCommand(line, location, unkeyed).shown,
    turn,
  });
  const { placeBeside, stopped, say } = queue;
  const named = await orBeside(parent, () => namedCommand(line, location, queue.digest), {
    placeBeside,
    pauses: pausesUntil(stopped),
    say,
  });
  // Nothing was asked of the queue yet: no row to leave, no files read.
  if (named.outcome === "stopped") return unqueued(named);
  if (named.outcome === "inside") return unqueued(named);
  if (named.outcome === "beside") return unqueued({ ...named, queuedAs: undefined });
  const { task, shown } = named.answer;
  const readContent = contentReader(task, checks);
  const identity: Identity = {
    ...thisProcess(),
    session: request.session,
    class: rule.class,
    task,
    line: shown,
    folder: request.folder,
    priority: request.priority,
    defaultCost: rule.cost,
    timeout: limit,
  };
  const arrival = await enterQueue({
    identity,
    givenCost: request.cost ?? null,
    ofWrapper,
    parent,
    fresh: request.fresh,
    readContent,
  });
  const turn = await waitForTurn(arrival, queue);
  if (turn.outcome === "beside" || turn.outcome === "stopped") return unqueued(turn);
  return { outcome: "queued", task, shown, readContent, job: arrival.job, turn };
}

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
  { store, say, acts }: Pick<Queue, "store" | "say" | "acts">,
  { run, task, result, content, readContent, history }: EndedRun,
): Promise<void> {
  await acts.run("end", async (act) => {
    await record(say, async () => {
      // Files changed during the wait or the run: the pass says nothing of what was asked.
      const proven =
        hasPassed(result) && content !== undefined && (await readContent())?.key === content.key;
      const pass = content && { key: content.key, proven };
      await whileBusy(act, (attempt) => settleRun(store, attempt, { run, task, result, pass }));
    });
    if (history !== undefined) await rememberIn(act, store, history, say);
  });
}

/** What a command is started with. */
interface Start {
  argv: string[];
  env: Environment;
  folder: string;
  /** It takes a place of its own, so it gets a container of its own where one can be had. */
  contained: boolean;
}

/** A job that has a row: what holds its place is written there. */
interface Placed {
  /** What names it to the command started inside it; its row is written by `job`. */
  id: number;
  startedAt: number;
  /** Its identity is the `menisk run` that waits for it. */
  job: Arrival["job"];
}

/**
 * Starts the command and follows it to its end, the one launch of every run; undefined when it was not allowed to
 * run, and said why. No command is started without a watch, said unguarded when its ceiling is unknown, before it
 * starts.
 */
async function follow(
  start: Start,
  placed: Placed | undefined,
  queue: Queue,
  supervision: Supervision,
): Promise<Supervised | undefined> {
  if (!supervision.watch.guarded)
    queue.say("the memory at which the machine kills could not be read: this run is not guarded");
  const running = await begin(start, placed, queue);
  if (running === undefined) return undefined;
  return supervise(running, supervision);
}

/**
 * Starts the command, once the queue knows what holds its place; undefined when it was not allowed to run,
 * and said why. The sequence is the same everywhere: start, the rows if the job has one, release. Only a job with
 * its own place and no terminal gets a container: with one, the terminal reaches the command as it always did; and
 * a job inside another stays a member of its parent's container.
 */
async function begin(
  start: Start,
  placed: Placed | undefined,
  queue: Queue,
): Promise<Running | undefined> {
  const { store, say, acts } = queue;
  const started = start.contained && !hasTerminal() ? await inContainer(start, say) : undefined;
  if (started) {
    if (placed && !(await hold(queue, placed, started))) {
      started.abort();
      say("the queue stayed busy for a minute: the command was not started");
      return undefined;
    }
    started.release();
    return started;
  }
  const { running, pid } = launch(start.argv, start.env, start.folder);
  // Before anything else: killed in between, this process would leave a command without a place.
  if (placed && pid !== undefined) {
    await record(say, async () => {
      const identity = identityOf(pid);
      if (identity) {
        await acts.run("track", (act) =>
          whileBusy(act, (attempt) =>
            store.writeAct(attempt, () => store.holdFor(placed.job, identity)),
          ),
        );
      }
    });
  }
  return running;
}

async function inContainer(
  { argv, env, folder }: Start,
  say: Queue["say"],
): Promise<Contained | undefined> {
  try {
    return await startInContainer(argv, env, folder);
  } catch (error) {
    if (!(error instanceof NoContainer)) throw error;
    // A folder that cannot be entered is the command's own reason: the start that follows says it, and no more.
    if (canEnter(folder))
      say(`no container (${error.message}), so the command runs as it did before them`);
    return undefined;
  }
}

/**
 * The first of the two writes that must be done: what holds the place of the job, and where its
 * processes are kept. Only a busy database is waited for. False when it stayed busy: the command must not
 * start untracked. Any other failure is a queue that cannot be used: the command goes on beside it.
 */
async function hold(
  { store, say, acts }: Queue,
  { startedAt, job }: Placed,
  started: Contained,
): Promise<boolean> {
  const wrapper = { pid: job.pid, born: job.born };
  try {
    await acts.run("start", (act) =>
      whileBusy(act, (attempt) =>
        store.writeAct(attempt, () => {
          store.holdFor(wrapper, started.command);
          store.holdContainer({
            container: started.container,
            wrapper,
            command: started.command,
            startedAt,
          });
        }),
      ),
    );
  } catch (error) {
    if (error instanceof Busy) return false;
    say(notRecorded(error));
  }
  return true;
}

/** Said when the stop of a command ends with something of it still there. */
export const STILL_THERE = "something of it is still there after the stop";
/** The same for a job with a place, which is kept for it (`settleRun`): the sweeps end it (`isFree`). */
export const PLACE_HELD = `${STILL_THERE}: its place is held until that ends, or ${PATIENCE.lastWait / SECOND} s after the KILL`;

/**
 * What the caller is told of a command that ended, and how it ends. Every end has its line or its silence. The command
 * is said as a store shows it: what reads this stderr (an agent, a log) keeps it.
 */
export function exitOf(
  result: Supervised,
  queue: Pick<Queue, "say" | "units">,
  minutes: number,
  { text: line }: ShownLine,
  placed: boolean,
): RunEnding {
  const { say, units } = queue;
  if (result.left) say(placed ? PLACE_HELD : STILL_THERE);
  switch (result.end) {
    case "exited":
      return result.status;
    case "stopped":
      return "stopped";
    case "unwatched":
      say(`the guard of its container ended without a report, so the command was stopped: ${line}`);
      return "catchAll";
    case "too long":
      say(`stopped after ${units.minutes(minutes)} (--timeout allows more): ${line}`);
      return "tooLong";
    case "runaway":
      say(
        `stopped after ${units.minutes(result.span / MINUTE)} above ${units.size(result.threshold)} with the memory under pressure (peak ${units.size(result.peak)}): it leaks or loops, run it again once that is fixed: ${line}`,
      );
      return "runaway";
  }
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
    peak: measured(result.peak),
    // From the same start as `ran`, so the two are read one against the other.
    peakedAwake: result.peakedAt ? spanBetween(turn.started, result.peakedAt).awake : null,
    estimate: turn.cost,
    strain: result.strain,
    pressureAtStart: turn.pressure,
  };
}

/** Once the command runs, its own result is what the caller gets, whatever the queue does. */
async function record(say: Queue["say"], work: () => void | Promise<void>): Promise<void> {
  try {
    await work();
  } catch (error) {
    say(notRecorded(error));
  }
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
  store: QueueStore,
  attempt: Attempt,
  { run, task, result, pass }: Settled,
): void {
  const peak = measured(result.peak);
  store.writeAct(attempt, () => {
    if (run) {
      if (result.left) store.keepStop(run, result.left);
      else store.leave(run);
    }
    if (teaches(result) && peak !== null)
      store.saveRun(task, { peak, showsNeed: hasPassed(result) && result.complete });
    if (pass?.proven) store.savePass(pass.key, clock.now().wall);
    if (pass && hasFailed(result)) store.forgetPass(pass.key);
  });
}
