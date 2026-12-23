import { clock } from "../adapters/clock.ts";
import { readCeiling, readPressure } from "../adapters/machine.ts";
import { Busy, Unsupported } from "../adapters/no-answer.ts";
import {
  enterContainers,
  hasTerminal,
  identityOf,
  keepAwake,
  launch,
  runningTree,
  startInContainer,
  thisProcess,
} from "../adapters/processes.ts";
import type { NewJob, QueueStore, Remembered } from "../adapters/queue-store.ts";
import { type Reading, spanBetween } from "../domain/awake.ts";
import { type Contained, NoContainer, type Running } from "../domain/container.ts";
import type { Digest } from "../domain/digest.ts";
import { EXIT_CODES } from "../domain/exit-codes.ts";
import { measured, outcomeOf, teaches } from "../domain/history.ts";
import { type MemoryWatch, memoryWatch } from "../domain/memory-watch.ts";
import { JOB_VARIABLE } from "../domain/queue.ts";
import { isRefused, MINUTE, type Rule } from "../domain/rule.ts";
import { displayOf, type Task } from "../domain/task.ts";
import { type Environment, limitedCommand, limitedEnvironment } from "../domain/workers.ts";
import { contentReader } from "./content-reader.ts";
import { knownCommand } from "./known-command.ts";
import { lineOf } from "./line-of.ts";
import { remember } from "./remember.ts";
import { type Supervised, type Supervision, supervise } from "./supervise.ts";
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

/** Runs a command when the machine has room for it, and gives its exit code. */
export async function runJob(request: JobRequest, queue: Queue): Promise<number> {
  const { command, env } = request;
  const { store, stopped, say } = queue;
  // Before anything is started, `knownCommand` included: some systems must join the job's container first.
  enterContainers();
  const normal = lineOf(command);
  const { rule, task, checks } = await knownCommand(
    normal,
    request.folder,
    queue.rules,
    queue.digest,
  );
  if (isRefused(rule, request.allowRefused)) {
    say(`refused, ${rule.why}`);
    return EXIT_CODES.forThePerson;
  }

  const readContent = contentReader(task, checks);
  const line = displayOf(normal, queue.digest);
  const identity: Identity = {
    ...thisProcess(),
    session: request.session,
    class: rule.class,
    task,
    line,
    folder: request.folder,
    priority: request.priority,
    defaultCost: rule.cost,
    givenCost: request.cost ?? null,
    timeout: request.timeout ?? rule.timeout,
  };
  const arrival = await enterQueue({
    identity,
    parent: env[JOB_VARIABLE] ? Number(env[JOB_VARIABLE]) : undefined,
    fresh: request.fresh,
    readContent,
  });
  const { job, parent } = arrival;
  // Said once for this run: a clock that cannot be read is kept so for the life of the process, which cannot know
  // whether another run said it. The times and the sweeps then count the sleep, as before. The limit of this run falls
  // back to the timer of the process, which counts the sleep on Linux and not on macOS, so the line does not claim it.
  if (clock.unread)
    say(`${clock.unread}, so the times and the sweeps count the sleep of the machine`);
  // Held from the arrival to the end of this run: its wait and its run, and nothing else.
  keepAwake(process.pid);
  let turn: Turn;
  try {
    turn = await waitForTurn(arrival, queue);
  } catch (error) {
    if (!(error instanceof Unsupported)) throw error;
    // No queue is possible here: in doubt, the work goes on.
    say(`${error.message}, so the command runs beside the queue`);
    const result = await supervise(runningTree(launch(command, env)), {
      limit: job.timeout,
      stopped,
    });
    return exitOf(result, queue, job.timeout, line.text);
  }
  if (turn.outcome === "stopped") return EXIT_CODES.stopped;
  if (turn.outcome === "passed") {
    say(`already passed on this content (${turn.content.name}), not run again (--fresh runs it)`);
    return EXIT_CODES.passed;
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
  const result = await follow(argv, environment, placed, queue, {
    limit: job.timeout,
    stopped,
    say,
    watch,
  });
  if (result === undefined) return EXIT_CODES.catchAll;
  const ended = clock.now();
  await record(say, async () => {
    // Files changed during the wait or the run: the pass says nothing of what was asked.
    const proven =
      hasPassed(result) && content !== undefined && (await readContent())?.key === content.key;
    const pass = content && { key: content.key, proven };
    await whileBusy(() => settleRun(store, { id, task, result, pass }));
  });
  if (turn.outcome === "started") {
    remember(store, remembered(job, turn, result, ended), say);
  }
  return exitOf(result, queue, job.timeout, line.text);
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
  argv: string[],
  env: Environment,
  placed: Placed | undefined,
  queue: Queue,
  supervision: Supervision & { watch: MemoryWatch },
): Promise<Supervised | undefined> {
  if (!supervision.watch.guarded)
    queue.say("the memory at which the machine kills could not be read: this run is not guarded");
  const running = await begin(argv, env, placed, queue);
  if (running === undefined) return undefined;
  const result = await supervise(running, supervision);
  const told = running.said?.();
  if (told) queue.say(told);
  return result;
}

/**
 * Starts the command, once the queue knows what holds its place; undefined when it was not allowed to run,
 * and said why. The sequence is the same everywhere: start, the rows, release. Only a job with its own
 * place and no terminal gets a container: with one, the terminal reaches the command as it always did; and
 * a job inside another stays a member of its parent's container.
 */
async function begin(
  argv: string[],
  env: Environment,
  placed: Placed | undefined,
  { store, say }: Queue,
): Promise<Running | undefined> {
  const started = placed && !hasTerminal() ? await inContainer(argv, env, say) : undefined;
  if (started && placed) {
    if (!(await hold(store, placed, started, say))) {
      started.abort();
      say("the queue stayed busy for a minute: the command was not started");
      return undefined;
    }
    started.release();
    return started;
  }
  const child = launch(argv, env);
  // Before anything else: killed in between, this process would leave a command without a place.
  await record(say, () => {
    const identity = identityOf(child.pid);
    if (placed && identity) store.transaction(() => store.holdFor(placed.id, identity));
  });
  return runningTree(child);
}

async function inContainer(
  argv: string[],
  env: Environment,
  say: Queue["say"],
): Promise<Contained | undefined> {
  try {
    return await startInContainer(argv, env);
  } catch (error) {
    if (!(error instanceof NoContainer)) throw error;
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
  store: QueueStore,
  { id, startedAt, job }: Placed,
  started: Contained,
  say: Queue["say"],
): Promise<boolean> {
  const wrapper = { pid: job.pid, born: job.born };
  try {
    await whileBusy(() =>
      store.transaction(() => {
        store.holdFor(id, started.command);
        store.holdContainer(id, {
          container: started.container,
          wrapper,
          command: started.command,
          startedAt,
        });
      }),
    );
  } catch (error) {
    if (error instanceof Busy) return false;
    say(`the queue has not recorded this job: ${error instanceof Error ? error.message : error}`);
  }
  return true;
}

/** What the caller is told of a command that ended, and its exit code. Every end has its line or its silence. */
export function exitOf(
  result: Supervised,
  queue: Pick<Queue, "say" | "units">,
  minutes: number,
  line: string,
): number {
  const { say, units } = queue;
  switch (result.end) {
    case "exited":
      return result.exitCode;
    case "stopped":
      return EXIT_CODES.stopped;
    case "unwatched":
      say(`the guard of its container ended without a report, so the command was stopped: ${line}`);
      return EXIT_CODES.catchAll;
    case "too long":
      say(`stopped after ${units.minutes(minutes)} (--timeout allows more): ${line}`);
      return EXIT_CODES.tooLong;
    case "runaway":
      say(
        `stopped after ${units.minutes(result.span / MINUTE)} above ${units.size(result.threshold)} with the memory under pressure (peak ${units.size(result.peak)}): it leaks or loops, run it again once that is fixed: ${line}`,
      );
      return EXIT_CODES.runaway;
  }
}

export function remembered(
  job: Pick<NewJob, "task" | "session" | "class" | "queuedAt" | "queuedAwake">,
  turn: Pick<Started, "lane" | "cost" | "started">,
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

const hasPassed = (result: Supervised) => result.end === "exited" && result.exitCode === 0;
const hasFailed = (result: Supervised) => result.end === "exited" && result.exitCode !== 0;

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
export function settleRun(store: QueueStore, { id, task, result, pass }: Settled): void {
  const peak = measured(result.peak);
  store.transaction(() => {
    if (id !== undefined) store.remove(id);
    if (teaches(result) && peak !== null) store.saveRun(task, { peak, passed: hasPassed(result) });
    if (pass?.proven) store.savePass(pass.key, clock.now().wall);
    if (pass && hasFailed(result)) store.forgetPass(pass.key);
  });
}
