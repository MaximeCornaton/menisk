import { thisProcess } from "../adapters/processes.ts";
import type { NormalLine } from "../domain/command-line.ts";
import { type Digest, unkeyed } from "../domain/digest.ts";
import { markOf } from "../domain/job-mark.ts";
import type { ProcessIdentity } from "../domain/processes.ts";
import type { ShownLine, Task } from "../domain/task.ts";
import type { Environment } from "../domain/workers.ts";
import { type Arrival, enterQueue, type Identity } from "./arrival.ts";
import { type Beside, type Inside, orBeside, type Stopped } from "./beside.ts";
import { type ContentReader, contentReader } from "./content-reader.ts";
import { type JudgedCommand, namedCommand } from "./known-command.ts";
import { pausesUntil } from "./next-poll.ts";
import { type Turn, type Waiting, waitForTurn } from "./wait-for-turn.ts";

/** What a turn is asked for, beyond the command. */
export interface TurnRequest {
  folder: string;
  env: Environment;
  session: number;
  priority: boolean;
  /** Runs even when a pass is kept. */
  fresh: boolean;
  /** The GB its person asked for: what the runs of the command are held against. */
  cost: number | undefined;
}

/** What a turn is taken with: the wait, and the digest that names the command. */
export interface TurnPorts extends Waiting {
  /** What stands for a value that is never kept: the secrets of a line are hidden by it before the store sees them. */
  digest: Digest;
}

/** What a run that reached the queue goes on with. */
interface Queued extends Pick<Arrival, "job"> {
  outcome: "queued";
  task: Task;
  shown: ShownLine;
  readContent: ContentReader;
  turn: Exclude<Turn, Beside | Stopped>;
  run: ProcessIdentity;
}

/** A run that keeps nothing in the queue: beside it, inside a job while it cannot be read, or stopped. */
interface Unqueued {
  outcome: "unqueued";
  shown: ShownLine;
  turn: Inside | (Beside & { queuedAs: ProcessIdentity | undefined }) | Stopped;
  /** This `menisk run`, undefined where it was never told. */
  run: ProcessIdentity | undefined;
}

/**
 * Names the command and this run for the store, arrives in the queue and waits for the turn: everything that needs the
 * queue, with the key and the name of its process that stand with it, so that each asks through `orBeside`. The name is
 * asked here alone, first and until it is told once: it is what the command carries, however the turn ends.
 */
export async function takeTurn(
  request: TurnRequest,
  ports: TurnPorts,
  line: NormalLine,
  { rule, ofWrapper, location, checks }: JudgedCommand,
  limit: number,
): Promise<Queued | Unqueued> {
  const parent = markOf(request.env);
  let run: ProcessIdentity | undefined;
  /** Shown as a command with no key is: what reads it is not a store. */
  const unqueued = (turn: Unqueued["turn"]): Unqueued => ({
    outcome: "unqueued",
    shown: namedCommand(line, location, unkeyed).shown,
    turn,
    run,
  });
  const { placeBeside, stopped, say } = ports;
  const named = await orBeside(
    parent,
    () => {
      // Before the key: a failure to be named this time ends the run, whatever else cannot be had.
      run ??= thisProcess();
      return { ...namedCommand(line, location, ports.digest), run };
    },
    { placeBeside, pauses: pausesUntil(stopped), say, named: () => run !== undefined },
  );
  // Nothing was asked of the queue yet: no row to leave, no files read.
  if (named.outcome === "stopped") return unqueued(named);
  if (named.outcome === "inside") return unqueued(named);
  if (named.outcome === "beside") return unqueued({ ...named, queuedAs: undefined });
  const { task, shown, run: self } = named.answer;
  const readContent = contentReader(task, checks);
  const identity: Identity = {
    ...self,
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
  const turn = await waitForTurn(arrival, ports);
  if (turn.outcome === "beside" || turn.outcome === "stopped") return unqueued(turn);
  return { outcome: "queued", task, shown, readContent, job: arrival.job, turn, run: self };
}
