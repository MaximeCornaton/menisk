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
  startInContainer,
  thisProcess,
} from "../adapters/processes.ts";
import type { JobFacts, QueueStore, Remembered } from "../adapters/queue-store.ts";
import type { Attempt } from "../domain/acts.ts";
import { type Reading, spanBetween } from "../domain/awake.ts";
import type { NormalLine } from "../domain/command-line.ts";
import { type Contained, NoContainer, type Running } from "../domain/container.ts";
import { type Digest, unkeyed } from "../domain/digest.ts";
import { succeeded } from "../domain/exit-codes.ts";
import type { RunEnding } from "../domain/exits.ts";
import { measured, outcomeOf, teaches } from "../domain/history.ts";
import { JOB_VARIABLE, markOf } from "../domain/job-mark.ts";
import { type MemoryWatch, memoryWatch } from "../domain/memory-watch.ts";
import type { Pressure } from "../domain/queue.ts";
import { isRefused, MINUTE, type Rule } from "../domain/rule.ts";
import type { ShownLine, Task } from "../domain/task.ts";
import { type Environment, limitedCommand, limitedEnvironment } from "../domain/workers.ts";
import { type Beside, orBeside, type Stopped } from "./beside.ts";
import { type Content, type ContentReader, contentReader } from "./content-reader.ts";
import { marked, markedBeside } from "./job-mark.ts";
import {
  type JudgedCommand,
  judgedCommand,
  type NamedCommand,
  namedCommand,
} from "./known-command.ts";
import { lineOf } from "./line-of.ts";
import { rememberIn } from "./remember.ts";
import { type Supervised, type Supervision, supervise } from "./supervise.ts";
import { type Entry, takeIn } from "./take-in.ts";
import {
  type Arrival,
  enterQueue,
  type Identity,
  type Turn,
  type Waiting,
  waitForTurn,
} from "./wait-for-turn.ts";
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
  const taken = await takeTurn(request, queue, normal, judged, limit);
  if (taken.outcome === "stopped") return "stopped";
  if (taken.outcome === "beside") {
    say(`${taken.reason}, so the command runs beside the queue`);
    const result = await runBeside(request, queue, limit, taken);
    return exitOf(result, queue, limit, namedCommand(normal, judged.location, unkeyed).shown);
  }
  const { turn, task, shown, readContent, job } = taken;
  if (turn.outcome === "passed") {
    say(`already passed on this content (${turn.content.name}), not run again (--fresh runs it)`);
    return "passed";
  }
  const id = turn.outcome === "started" ? turn.id : undefined;
  // What the turn is about: the files it arrived with, or that it read again before a pass answered.
  const { content } = turn;

  const limited = limitedEnvironment(env, turn.capacity);
  // A job inside another keeps the mark it has.
  const environment = id === undefined ? limited : marked(limited, { id });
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
  return exitOf(result, queue, limit, shown);
}

/**
 * The command beside the queue, followed to its end. One that has no job around it is told to the queue as soon as
 * it answers, and ends there as every run does.
 */
async function runBeside(
  { command, env, folder }: JobRequest,
  queue: Queue,
  limit: number,
  { inside, entry }: Unqueued,
): Promise<Supervised> {
  const { stopped, say } = queue;
  const started = clock.now();
  // A job inside another keeps the mark it has.
  const { running, pid } = launch(command, inside ? env : markedBeside(env), folder);
  const followed = supervise(running, { limit, stopped, say });
  const over = followed.then((): true => true);
  const takingIn = inside ? undefined : takeIn(queue, () => entry(started), { started, pid, over });
  const result = await followed;
  const ended = clock.now();
  const taken = await takingIn;
  if (taken) {
    const { id, lane, cost, content, arrival } = taken;
    // The machine that let it start was never read.
    const turn = { lane, cost, started, pressure: null };
    await endRun(queue, {
      id,
      task: arrival.job.task,
      result,
      content,
      readContent: arrival.readContent,
      history: remembered(arrival.job, turn, result, ended),
    });
  }
  return result;
}

/** What a run that reached the queue goes on with. */
interface Queued extends Pick<Arrival, "job"> {
  outcome: "queued";
  task: Task;
  shown: ShownLine;
  readContent: ContentReader;
  turn: Exclude<Turn, Beside | Stopped>;
}

/** A run beside the queue, and what tells the queue of it, asked once it can. */
interface Unqueued extends Beside {
  entry: (started: Reading) => Promise<Entry>;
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
): Promise<Queued | Unqueued | Stopped> {
  const parent = markOf(request.env[JOB_VARIABLE]);
  const name = () => namedCommand(line, location, queue.digest);
  const enter = (
    { task, shown }: NamedCommand,
    readContent: ContentReader,
    now?: () => Reading,
  ) => {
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
    const givenCost = request.cost ?? null;
    const { fresh } = request;
    return enterQueue({ identity, givenCost, ofWrapper, parent, fresh, readContent }, now);
  };
  const named = await orBeside(parent, name, queue);
  if (named.outcome === "stopped") return named;
  if (named.outcome === "beside") {
    // Named only once its key can be had, after its start: what its files were then can no longer be told.
    const entry = async (started: Reading) => {
      const arrival = await enter(
        name(),
        async () => undefined,
        () => started,
      );
      return { arrival, row: undefined, content: undefined };
    };
    return { ...named, entry };
  }
  const { task, shown } = named.answer;
  const readContent = contentReader(task, checks);
  const arrival = await enter(named.answer, readContent);
  const turn = await waitForTurn(arrival, queue);
  if (turn.outcome === "stopped") return turn;
  if (turn.outcome === "beside") {
    const { row, content, ...beside } = turn;
    return { ...beside, entry: async () => ({ arrival, row, content }) };
  }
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

/**
 * What the caller is told of a command that ended, and how it ends. Every end has its line or its silence. The command
 * is said as a store shows it: what reads this stderr (an agent, a log) keeps it.
 */
export function exitOf(
  result: Supervised,
  queue: Pick<Queue, "say" | "units">,
  minutes: number,
  { text: line }: ShownLine,
): RunEnding {
  const { say, units } = queue;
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
  turn: Pick<Started, "lane" | "cost" | "started"> & { pressure: Pressure | null },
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
 * it, `teaches`: a runaway or a stop does not), and the pass of its content.
 */
export function settleRun(
  store: QueueStore,
  attempt: Attempt,
  { id, task, result, pass }: Settled,
): void {
  const peak = measured(result.peak);
  store.writeAct(attempt, () => {
    if (id !== undefined) store.remove(id);
    if (teaches(result) && peak !== null) store.saveRun(task, { peak, passed: hasPassed(result) });
    if (pass?.proven) store.savePass(pass.key, clock.now().wall);
    if (pass && hasFailed(result)) store.forgetPass(pass.key);
  });
}
