import { clock } from "../adapters/clock.ts";
import { readCeiling, readPressure } from "../adapters/machine.ts";
import { Busy, Unsupported } from "../adapters/no-answer.ts";
import {
  canEnter,
  enterContainers,
  hasTerminal,
  identityOf,
  keepAwake,
  launch,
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
import { type MemoryWatch, memoryWatch } from "../domain/memory-watch.ts";
import { NOT_COMPARED } from "../domain/pass.ts";
import { JOB_VARIABLE } from "../domain/queue.ts";
import { isRefused, MINUTE, type Rule, SECOND } from "../domain/rule.ts";
import { NO_RECORD } from "../domain/stop-record.ts";
import type { ShownLine, Task } from "../domain/task.ts";
import { type Environment, limitedCommand, limitedEnvironment } from "../domain/workers.ts";
import { type Arrival, enterQueue, type Identity } from "./arrival.ts";
import { type Content, type ContentReader, contentReader } from "./content-reader.ts";
import { type JudgedCommand, judgedCommand, namedCommand } from "./known-command.ts";
import { lineOf } from "./line-of.ts";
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
  // Held from here to the end of this run: its arrival, its wait and its run, and nothing else.
  keepAwake(process.pid);
  const limit = request.timeout ?? rule.timeout;
  let taken: Taken;
  try {
    taken = await takeTurn(request, queue, normal, judged, limit);
  } catch (error) {
    if (!(error instanceof Unsupported)) throw error;
    // No queue is possible here: in doubt, the work goes on.
    say(`${error.message}, so the command runs beside the queue`);
    const { running } = launch(command, env, request.folder);
    const result = await supervise(running, { limit, stopped, say, record: NO_RECORD });
    const { shown } = namedCommand(normal, judged.location, unkeyed);
    return exitOf(result, queue, limit, shown, false);
  }
  const { turn, task, shown, readContent, job, parent } = taken;
  if (turn.outcome === "stopped") return "stopped";
  if (turn.outcome === "passed") {
    say(
      `already passed on this content (${turn.content.name}), not run again; ${NOT_COMPARED} (--fresh runs it)`,
    );
    return "passed";
  }
  const id = turn.outcome === "started" ? turn.id : undefined;
  // What the turn is about: the files it arrived with, or that it read again before a pass answered.
  const { content } = turn;

  const environment = {
    ...limitedEnvironment(env, turn.capacity),
    [JOB_VARIABLE]: String(id ?? parent),
  };
  const argv = limitedCommand(normal, turn.capacity);
  const placed =
    turn.outcome === "started" ? { id: turn.id, startedAt: turn.started.wall, job } : undefined;
  // The ceiling is read here, when the watch is made, before the command starts.
  const watch = memoryWatch({ ceiling: readCeiling, pressure: readPressure });
  const start = { argv, env: environment, folder: request.folder };
  const result = await follow(start, placed, queue, {
    limit,
    stopped,
    say,
    watch,
    record: placed ? stopRecordOf(queue.store, queue.acts, placed.id) : NO_RECORD,
  });
  if (result === undefined) return "catchAll";
  const ended = clock.now();
  await endRun(queue, {
    id,
    task,
    result,
    content,
    readContent,
    history: turn.outcome === "started" ? remembered(job, turn, result, ended) : undefined,
  });
  return exitOf(result, queue, limit, shown, id !== undefined);
}

/** What a run that reached the queue goes on with. */
interface Taken extends Pick<Arrival, "job" | "parent"> {
  task: Task;
  shown: ShownLine;
  readContent: ContentReader;
  turn: Turn;
}

/**
 * Names the command for the store, arrives in the queue and waits for the turn: everything that needs the queue, and
 * the key that stands with it, so that `Unsupported` from any of them sends the command beside the queue.
 */
async function takeTurn(
  request: JobRequest,
  queue: Queue,
  line: NormalLine,
  { rule, ofWrapper, location, checks }: JudgedCommand,
  limit: number,
): Promise<Taken> {
  const { task, shown } = namedCommand(line, location, queue.digest);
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
    parent: request.env[JOB_VARIABLE] ? Number(request.env[JOB_VARIABLE]) : undefined,
    fresh: request.fresh,
    readContent,
  });
  const { job, parent } = arrival;
  return { task, shown, readContent, job, parent, turn: await waitForTurn(arrival, queue) };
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
  { id, task, result, content, readContent, history }: EndedRun,
): Promise<void> {
  await acts.run("end", async (act) => {
    await record(say, async () => {
      // Files changed during the wait or the run: the pass says nothing of what was asked.
      const proven =
        hasPassed(result) && content !== undefined && (await readContent())?.key === content.key;
      const pass = content && { key: content.key, proven };
      await whileBusy(act, (attempt) => settleRun(store, attempt, { id, task, result, pass }));
    });
    if (history !== undefined) await rememberIn(act, store, history, say);
  });
}

/** What a command is started with. */
interface Start {
  argv: string[];
  env: Environment;
  folder: string;
}

/** A job that has its own place: the one inside another is not placed, and holds nothing. */
interface Placed {
  id: number;
  startedAt: number;
  /** Its identity is the `menisk run` that waits for it. */
  job: Arrival["job"];
}

/**
 * Starts the command and follows it to its end; undefined when it was not allowed to run, and said why. The command
 * it starts is never started without a watch, said unguarded when its ceiling is unknown, before it starts. The
 * command beside the queue (no queue is possible) keeps only its peak, by design.
 */
async function follow(
  start: Start,
  placed: Placed | undefined,
  queue: Queue,
  supervision: Supervision & { watch: MemoryWatch },
): Promise<Supervised | undefined> {
  if (!supervision.watch.guarded)
    queue.say("the memory at which the machine kills could not be read: this run is not guarded");
  const running = await begin(start, placed, queue);
  if (running === undefined) return undefined;
  return supervise(running, supervision);
}

/**
 * Starts the command, once the queue knows what holds its place; undefined when it was not allowed to run,
 * and said why. The sequence is the same everywhere: start, the rows, release. Only a job with its own
 * place and no terminal gets a container: with one, the terminal reaches the command as it always did; and
 * a job inside another stays a member of its parent's container.
 */
async function begin(
  start: Start,
  placed: Placed | undefined,
  queue: Queue,
): Promise<Running | undefined> {
  const { store, say, acts } = queue;
  const started = placed && !hasTerminal() ? await inContainer(start, say) : undefined;
  if (started && placed) {
    if (!(await hold(queue, placed, started))) {
      started.abort();
      say("the queue stayed busy for a minute: the command was not started");
      return undefined;
    }
    started.release();
    return started;
  }
  const { running, pid } = launch(start.argv, start.env, start.folder);
  // Before anything else: killed in between, this process would leave a command without a place.
  await record(say, async () => {
    const identity = pid === undefined ? undefined : identityOf(pid);
    if (placed && identity) {
      await acts.run("track", (act) =>
        whileBusy(act, (attempt) =>
          store.writeAct(attempt, () => store.holdFor(placed.id, identity)),
        ),
      );
    }
  });
  return running;
}

async function inContainer(
  { argv, env, folder }: Start,
  say: Queue["say"],
): Promise<Contained | undefined> {
  try {
    return await startInContainer(argv, env);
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
  { id, startedAt, job }: Placed,
  started: Contained,
): Promise<boolean> {
  const wrapper = { pid: job.pid, born: job.born };
  try {
    await acts.run("start", (act) =>
      whileBusy(act, (attempt) =>
        store.writeAct(attempt, () => {
          store.holdFor(id, started.command);
          store.holdContainer(id, {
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
    say(`the queue has not recorded this job: ${error instanceof Error ? error.message : error}`);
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
    say(`the queue has not recorded this job: ${error instanceof Error ? error.message : error}`);
  }
}

const hasPassed = (result: Supervised) =>
  result.end === "exited" && succeeded(result.status.status);
const hasFailed = (result: Supervised) =>
  result.end === "exited" && !succeeded(result.status.status);

/** What a finished run leaves in the queue. */
interface Settled {
  /** The place it held, none for a job inside another. */
  id: number | undefined;
  task: Task;
  result: Supervised;
  /** What a pass of it would prove, undefined when a pass is not kept; `proven` when it passed on the files of its turn (the ones it arrived with, or read again before a pass answered). */
  pass: { key: string; proven: boolean } | undefined;
}

/**
 * In one transaction, the place is given back and what the run showed is kept: what it needs (only a run that shows
 * it, `teaches`: a runaway or a stop does not), and the pass of its content. A run whose stop left something does not
 * end its place: it keeps it with its stop written, whatever was written during the stop, and the sweeps end it.
 */
export function settleRun(
  store: QueueStore,
  attempt: Attempt,
  { id, task, result, pass }: Settled,
): void {
  const peak = measured(result.peak);
  store.writeAct(attempt, () => {
    if (id !== undefined) {
      if (result.left) store.keepStop(id, result.left);
      else store.remove(id);
    }
    if (teaches(result) && peak !== null) store.saveRun(task, { peak, passed: hasPassed(result) });
    if (pass?.proven) store.savePass(pass.key, clock.now().wall);
    if (pass && hasFailed(result)) store.forgetPass(pass.key);
  });
}
