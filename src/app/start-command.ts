import { Busy } from "../adapters/no-answer.ts";
import {
  canEnter,
  hasTerminal,
  identityOf,
  launch,
  startInContainer,
} from "../adapters/processes.ts";
import type { Acts, RecordedName } from "../domain/acts.ts";
import type { NormalLine } from "../domain/command-line.ts";
import { type Contained, NoContainer, type Running } from "../domain/container.ts";
import { marked } from "../domain/job-mark.ts";
import type { Limits } from "../domain/machine.ts";
import type { ProcessIdentity } from "../domain/processes.ts";
import type { StoredQueue } from "../domain/stored-queue.ts";
import { MINUTE } from "../domain/units.ts";
import { type Environment, limitedCommand, limitedEnvironment } from "../domain/workers.ts";
import type { Arrival } from "./arrival.ts";
import { notRecorded, recorded } from "./not-recorded.ts";
import type { Telling } from "./run-ending.ts";
import { type Supervised, type Supervision, supervise } from "./supervise.ts";
import { whileBusy } from "./while-busy.ts";

/** What a start is given: what writes what holds the place of its job. */
interface StartPorts {
  store: Pick<StoredQueue, "writeAct" | "jobs">;
  acts: Acts<RecordedName>;
  say: (text: string) => void;
  units: Pick<Telling["units"], "minutes">;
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
export interface Placed {
  /** What names it to the command started inside it; its row is written by `job`. */
  id: number;
  startedAt: number;
  /** Its identity is the `menisk run` that waits for it. */
  job: Arrival["job"];
}

/**
 * The command and the variables it is started with, under the limits of its turn, none when it has none. A job inside
 * another has no place of its own: it keeps the mark it has, and stays in its parent's container.
 */
export function startOf(
  line: NormalLine,
  { env, folder }: { env: Environment; folder: string },
  {
    limits,
    takesPlace,
    run,
  }: { limits: Limits | undefined; takesPlace: boolean; run: ProcessIdentity | undefined },
  placed: Placed | undefined,
): Start {
  const limited = limits ? limitedEnvironment(env, limits) : env;
  return {
    argv: limits ? limitedCommand(line, limits) : [...line.raw],
    env: takesPlace ? marked(limited, { run, id: placed?.id }) : limited,
    folder,
    contained: takesPlace,
  };
}

/**
 * Starts the command and follows it to its end, the one launch of every run; undefined when it was not allowed to
 * run, and said why. No command is started without a watch, said unguarded when it can judge nothing, before it
 * starts.
 */
export async function follow(
  start: Start,
  placed: Placed | undefined,
  ports: StartPorts,
  supervision: Supervision,
): Promise<Supervised | undefined> {
  if (!supervision.watch.guarded)
    ports.say(
      "the memory at which the machine kills, or its pressure, cannot be read: this run is not guarded",
    );
  const running = await begin(start, placed, ports);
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
  ports: StartPorts,
): Promise<Running | undefined> {
  const { store, say, acts, units } = ports;
  const started = start.contained && !hasTerminal() ? await inContainer(start, say) : undefined;
  if (started) {
    const gaveUp = placed && (await hold(ports, placed, started));
    if (gaveUp !== undefined) {
      started.abort();
      const waited = units.minutes(gaveUp / MINUTE);
      say(`the queue stayed busy for ${waited}: the command was not started`);
      return undefined;
    }
    started.release();
    return started;
  }
  const { running, pid } = launch(start.argv, start.env, start.folder);
  // Before anything else: killed in between, this process would leave a command without a place.
  if (placed && pid !== undefined) {
    await recorded(say, async () => {
      const identity = identityOf(pid);
      if (identity) {
        await acts.run("track", (act) =>
          whileBusy(act, (attempt) =>
            store.writeAct(attempt, () => store.jobs.holdFor(placed.job, identity)),
          ),
        );
      }
    });
  }
  return running;
}

async function inContainer(
  { argv, env, folder }: Start,
  say: StartPorts["say"],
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
 * processes are kept. Only a busy database is waited for. When it stayed busy, gives the milliseconds its act had
 * for it: the command must not start untracked. Any other failure is a queue that cannot be used: the command goes on
 * beside it.
 */
async function hold(
  { store, say, acts }: StartPorts,
  { startedAt, job }: Placed,
  started: Contained,
): Promise<number | undefined> {
  const wrapper = { pid: job.pid, born: job.born };
  return acts.run("start", async (act) => {
    try {
      await whileBusy(act, (attempt) =>
        store.writeAct(attempt, () => {
          store.jobs.holdFor(wrapper, started.command);
          store.jobs.holdContainer({
            container: started.container,
            wrapper,
            command: started.command,
            startedAt,
          });
        }),
      );
    } catch (error) {
      if (error instanceof Busy) return act.budget;
      say(notRecorded(error));
    }
    return undefined;
  });
}
