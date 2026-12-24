import { clock } from "../adapters/clock.ts";
import { readMachine } from "../adapters/machine.ts";
import { NoAnswer, Unsupported } from "../adapters/no-answer.ts";
import { identityOf } from "../adapters/processes.ts";
import type { Reading } from "../domain/awake.ts";
import type { Lane } from "../domain/queue.ts";
import type { Content } from "./content-reader.ts";
import { nextPoll } from "./next-poll.ts";
import { queueState } from "./queue-state.ts";
import { type Arrival, entryWeight, type Waiting } from "./wait-for-turn.ts";
import { blocking } from "./while-busy.ts";

/** What the queue is told of a command that runs beside it. */
export interface Entry {
  arrival: Arrival;
  /** The row the job waited with, if it had one. */
  row: number | undefined;
  /** The files it started on, which it proves its pass for; undefined where they cannot be told. */
  content: Content | undefined;
}

/** A command beside the queue that the queue took in: from then on a job that runs, as any other. */
export interface TakenIn extends Entry {
  id: number;
  lane: Lane;
  cost: number;
}

/** The command that runs beside the queue. */
export interface Besides {
  started: Reading;
  /** Undefined when it could not be started. */
  pid: number | undefined;
  /** Settles when it has ended. */
  over: Promise<true>;
}

/**
 * The process beside the queue owns the fact that its command runs, so it writes it: at each poll it asks the queue,
 * and the first time the queue answers, the job is written as running, whatever the room says, since its memory is
 * used. From then on the room, `status`, the same check and the limit follow from its row. Undefined when the command
 * ended first.
 */
export async function takeIn(
  { store, acts, say }: Pick<Waiting, "store" | "acts" | "say">,
  entry: () => Promise<Entry>,
  { started, pid, over }: Besides,
): Promise<TakenIn | undefined> {
  let known: Entry | undefined;
  for (;;) {
    try {
      known ??= await entry();
      return admit(known);
    } catch (error) {
      // No answer yet: asked again. Anything else will not get better.
      if (!(error instanceof NoAnswer || error instanceof Unsupported)) {
        say(
          `the queue has not recorded this job: ${error instanceof Error ? error.message : error}`,
        );
        return undefined;
      }
    }
    if (await nextPoll(over)) return undefined;
  }

  function admit(entry: Entry): TakenIn {
    const { arrival, row, content } = entry;
    const { capacity } = readMachine();
    const command = pid === undefined ? undefined : identityOf(pid);
    return acts.run("takeIn", (act) =>
      blocking(act, (attempt) =>
        store.writeAct(attempt, () => {
          const id =
            row !== undefined && store.isWaiting(row)
              ? row
              : store.add({
                  ...arrival.job,
                  content: content?.key ?? null,
                  weight: entryWeight(arrival, store),
                });
          const held = queueState(store, capacity, clock.now()).waiting.find(
            (one) => one.id === id,
          );
          if (!held) throw new Error(`the row ${id} was written and is not there`);
          store.start(id, held.cost, started);
          if (command) store.holdFor(id, command);
          return { ...entry, id, lane: held.lane, cost: held.cost };
        }),
      ),
    );
  }
}
