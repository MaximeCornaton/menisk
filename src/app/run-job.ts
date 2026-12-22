import { clock } from "../adapters/clock.ts";
import { jobContainers, startInContainer } from "../adapters/containers.ts";
import { contentOf } from "../adapters/git.ts";
import { Busy, Unsupported } from "../adapters/no-answer.ts";
import { NotStarted } from "../adapters/not-started.ts";
import { identityOf, keepAwake, launch, runningTree, thisProcess } from "../adapters/processes.ts";
import type { NewJob, QueueStore, Remembered } from "../adapters/queue-store.ts";
import { type Reading, spanBetween } from "../domain/awake.ts";
import { type Contained, type Containers, NoContainer, type Running } from "../domain/container.ts";
import { PATIENCE } from "../domain/end-of-place.ts";
import { measured, outcomeOf } from "../domain/history.ts";
import { JOB_VARIABLE } from "../domain/queue.ts";
import { isRefused, type Rule } from "../domain/rule.ts";
import { exitCodeOf, NOT_FOUND_STATUS } from "../domain/signals.ts";
import { type Environment, limitedCommand, limitedEnvironment } from "../domain/workers.ts";
import { knownCommand } from "./known-command.ts";
import { remember } from "./remember.ts";
import { type Supervised, supervise } from "./supervise.ts";
import { type Turn, type Waiting, waitForTurn } from "./wait-for-turn.ts";
import { whileBusy } from "./while-busy.ts";

/** The exit codes a shell gives for a refused command, a time limit and a stop. */
const REFUSED = 2;
const TOO_LONG = 124;
const STOPPED = exitCodeOf("SIGTERM");
/** A command that nobody saw end: a failure, which says why. */
const LOST = 1;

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
  /** A time limit, in the units of whoever reads it. */
  minutes: (minutes: number) => string;
}

/** The status of a run that did not start its command because the queue stayed busy. */
const NOT_ALLOWED_STATUS = 1;

/** Runs a command when the machine has room for it, and gives its exit code. */
export async function runJob(request: JobRequest, queue: Queue): Promise<number> {
  const { command, env } = request;
  const { store, stopped, say } = queue;
  const { rule, task, checks } = await knownCommand(command, request.folder, queue.rules);
  if (isRefused(rule, request.allowRefused)) {
    say(`refused, ${rule.why}`);
    return REFUSED;
  }

  const readContent = async () => (checks === undefined ? undefined : contentOf(task, checks));
  const content = await readContent();
  const line = command.join(" ");
  const queued = clock.now();
  // Said once for this run: a clock that cannot be read is kept so for the life of the process, which cannot know
  // whether another run said it. The times and the sweeps then count the sleep, as before. The limit of this run falls
  // back to the timer of the process, which counts the sleep on Linux and not on macOS, so the line does not claim it.
  if (clock.unread)
    say(`${clock.unread}, so the times and the sweeps count the sleep of the machine`);
  const job = {
    ...thisProcess(),
    session: request.session,
    class: rule.class,
    task,
    line,
    folder: request.folder,
    content: content?.key ?? null,
    priority: request.priority,
    defaultCost: rule.cost,
    givenCost: request.cost ?? null,
    timeout: request.timeout ?? rule.timeout,
    queuedAt: queued.wall,
    queuedAwake: queued.awake,
  };
  const parent = env[JOB_VARIABLE] ? Number(env[JOB_VARIABLE]) : undefined;
  // Held from the arrival to the end of this run: its wait and its run, and nothing else.
  keepAwake(process.pid);
  let turn: Turn;
  try {
    turn = await waitForTurn({ job, parent, fresh: request.fresh }, queue);
  } catch (error) {
    if (!(error instanceof Unsupported)) throw error;
    // No queue is possible here: in doubt, the work goes on.
    say(`${error.message}, so the command runs beside the queue`);
    try {
      const result = await supervise(runningTree(launch(command, env)), job.timeout, stopped);
      return statusOf(result, queue, job.timeout, line);
    } catch (error) {
      return notStarted(error, say);
    }
  }
  if (turn.outcome === "stopped") return STOPPED;
  if (turn.outcome === "passed") {
    say(`already passed on this content (${content?.name}), not run again (--fresh runs it)`);
    return 0;
  }
  const id = turn.outcome === "started" ? turn.id : undefined;

  const environment = {
    ...limitedEnvironment(env, turn.capacity),
    [JOB_VARIABLE]: String(id ?? parent),
  };
  const argv = limitedCommand(command, turn.capacity);
  const placed =
    turn.outcome === "started" ? { id: turn.id, startedAt: turn.started.wall, job } : undefined;
  const running = await begin(argv, environment, placed, queue);
  if (typeof running === "number") return running;
  const result = await supervise(running, job.timeout, stopped, PATIENCE, say);
  const told = running.said?.();
  if (told) say(told);
  const ended = clock.now();
  const peak = measured(result.peak);
  await record(say, async () => {
    const passed = hasPassed(result);
    // Files changed during the wait or the run: the pass says nothing of what was asked.
    const proven = passed && content && (await readContent())?.key === content.key;
    await whileBusy(() =>
      store.transaction(() => {
        if (id !== undefined) store.remove(id);
        // Stopped on request, or lost from sight, a job has not shown what it needs.
        if (teaches(result) && peak !== null) store.saveRun(task, { peak, passed });
        if (proven) store.savePass(content.key, clock.now().wall);
        if (content && hasFailed(result)) store.forgetPass(content.key);
      }),
    );
  });
  if (turn.outcome === "started") {
    remember(store, remembered(job, turn, result, ended), say);
  }
  return statusOf(result, queue, job.timeout, line);
}

/**
 * The one place that tells a command the system could not start (a program that is missing): the line of the
 * system, and the status a shell gives it. Anything else that went wrong is not this.
 */
function notStarted(error: unknown, say: Queue["say"]): number {
  if (!(error instanceof NotStarted)) throw error;
  say(error.message);
  return NOT_FOUND_STATUS;
}

/** A job that has its own place: the one inside another is not placed, and holds nothing. */
interface Placed {
  id: number;
  startedAt: number;
  /** Its identity is the `menisk run` that waits for it. */
  job: NewJob;
}

/**
 * Starts the command, once the queue knows what holds its place; gives the status to exit with when it was not
 * allowed to run or could not be started, and said why. The sequence is the same everywhere: start, the rows, release. Only a job with its own
 * place and no terminal gets a container: with one, the terminal reaches the command as it always did; and
 * a job inside another stays a member of its parent's container.
 */
async function begin(
  argv: string[],
  env: Environment,
  placed: Placed | undefined,
  { store, say }: Queue,
): Promise<Running | number> {
  const holder = placed ? jobContainers.forNewJob() : undefined;
  const started = holder ? await inContainer(holder, argv, env, say) : undefined;
  if (started && placed) {
    if (!(await hold(store, placed, started, say))) {
      started.abort();
      say("the queue stayed busy for a minute: the command was not started");
      return NOT_ALLOWED_STATUS;
    }
    started.release();
    return started;
  }
  let child: Bun.Subprocess;
  try {
    child = launch(argv, env);
  } catch (error) {
    if (placed) await whileBusy(() => store.transaction(() => store.remove(placed.id)));
    return notStarted(error, say);
  }
  // Before anything else: killed in between, this process would leave a command without a place.
  await record(say, () => {
    const identity = identityOf(child.pid);
    if (placed && identity) store.transaction(() => store.holdFor(placed.id, identity));
  });
  return runningTree(child);
}

async function inContainer(
  containers: Containers,
  argv: string[],
  env: Environment,
  say: Queue["say"],
): Promise<Contained | undefined> {
  try {
    return await startInContainer(containers, argv, env);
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

function statusOf(result: Supervised, queue: Queue, minutes: number, line: string): number {
  const { say } = queue;
  if (result.end === "exited") return result.exitCode;
  if (result.end === "stopped") return STOPPED;
  if (result.end === "unwatched") {
    say(`the guard of its container ended without a report, so the command was stopped: ${line}`);
    return LOST;
  }
  say(`stopped after ${queue.minutes(minutes)} (--timeout allows more): ${line}`);
  return TOO_LONG;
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

/** A job that ended by itself, or at its limit, shows what it needs. */
const teaches = (result: Supervised) => result.end === "exited" || result.end === "too long";
const hasPassed = (result: Supervised) => result.end === "exited" && result.exitCode === 0;
const hasFailed = (result: Supervised) => result.end === "exited" && result.exitCode !== 0;
