import { contentOf } from "../adapters/git.ts";
import { Unsupported } from "../adapters/no-answer.ts";
import { identityOf, launch, thisProcess } from "../adapters/processes.ts";
import type { NewJob, Remembered } from "../adapters/queue-store.ts";
import { PATIENCE } from "../domain/end-of-place.ts";
import { elapsed, measured, outcomeOf } from "../domain/history.ts";
import { JOB_VARIABLE } from "../domain/queue.ts";
import { isRefused, type Rule } from "../domain/rule.ts";
import { type Environment, limitedCommand, limitedEnvironment } from "../domain/workers.ts";
import { knownCommand } from "./known-command.ts";
import { remember } from "./remember.ts";
import { type Supervised, supervise } from "./supervise.ts";
import { treeRecorder } from "./tree-recorder.ts";
import { type Turn, type Waiting, waitForTurn } from "./wait-for-turn.ts";

/** The exit codes a shell gives for a refused command, a time limit and a stop. */
const REFUSED = 2;
const TOO_LONG = 124;
const STOPPED = 143;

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
}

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
    queuedAt: Date.now(),
  };
  const parent = env[JOB_VARIABLE] ? Number(env[JOB_VARIABLE]) : undefined;
  let turn: Turn;
  try {
    turn = await waitForTurn({ job, parent, fresh: request.fresh }, queue);
  } catch (error) {
    if (!(error instanceof Unsupported)) throw error;
    // No queue is possible here: in doubt, the work goes on.
    say(`${error.message}, so the command runs beside the queue`);
    const result = await supervise(launch(command, env), job.timeout, stopped);
    return exitCodeOf(result, say, job.timeout, line);
  }
  if (turn.outcome === "stopped") return STOPPED;
  if (turn.outcome === "passed") {
    say(`already passed on this content (${content?.name}), not run again (--fresh runs it)`);
    return 0;
  }
  const id = turn.outcome === "started" ? turn.id : undefined;

  const child = launch(limitedCommand(command, turn.capacity), {
    ...limitedEnvironment(env, turn.capacity),
    [JOB_VARIABLE]: String(id ?? parent),
  });
  // Before anything else: killed in between, this process would leave a command without a place.
  await record(say, () => {
    const identity = identityOf(child.pid);
    if (id !== undefined && identity) store.transaction(() => store.holdFor(id, identity));
  });
  const track = id === undefined ? undefined : treeRecorder(store, id);
  const result = await supervise(child, job.timeout, stopped, PATIENCE, track);
  const endedAt = Date.now();
  const peak = measured(result.peak);
  await record(say, async () => {
    const passed = hasPassed(result);
    // Files changed during the wait or the run: the pass says nothing of what was asked.
    const proven = passed && content && (await readContent())?.key === content.key;
    store.transaction(() => {
      if (id !== undefined) store.remove(id);
      // Stopped on request, a job has not shown what it needs.
      if (result.end !== "stopped" && peak !== null) store.saveRun(task, { peak, passed });
      if (proven) store.savePass(content.key, Date.now());
      if (content && hasFailed(result)) store.forgetPass(content.key);
    });
  });
  if (turn.outcome === "started") {
    remember(store, remembered(job, turn, result, endedAt), say);
  }
  return exitCodeOf(result, say, job.timeout, line);
}

function exitCodeOf(result: Supervised, say: Queue["say"], minutes: number, line: string): number {
  if (result.end === "exited") return result.exitCode;
  if (result.end === "stopped") return STOPPED;
  say(`stopped after ${minutes} min (--timeout allows more): ${line}`);
  return TOO_LONG;
}

export function remembered(
  job: NewJob,
  turn: Started,
  result: Supervised,
  endedAt: number,
): Remembered {
  return {
    task: job.task,
    session: job.session,
    class: job.class,
    lane: turn.lane,
    outcome: outcomeOf(result),
    waited: elapsed(job.queuedAt, turn.startedAt),
    ran: elapsed(turn.startedAt, endedAt),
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

const hasPassed = (result: Supervised) => result.end === "exited" && result.exitCode === 0;
const hasFailed = (result: Supervised) => result.end === "exited" && result.exitCode !== 0;
