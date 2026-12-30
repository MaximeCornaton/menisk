/**
 * The queue in its file: the one door to it. It owns the connection and builds the parts that answer the port
 * (`domain/stored-queue.ts`), each from the handle of the act in progress, so that a statement outside an act fails.
 */
import type { Attempt } from "../../domain/acts.ts";
import type { QueueReading, StoredQueue } from "../../domain/stored-queue.ts";
import type { BusyAdvice, Connection, Connections } from "../connections.ts";
import { historyReading, historyStore } from "./history.ts";
import { type JobRows, jobsReading, jobsStore } from "./jobs.ts";
import { modeReading, modeStore } from "./mode.ts";
import { passesReading, passesStore } from "./passes.ts";
import { type Db, QUEUE_SCHEMA } from "./queue-schema.ts";
import { runsReading, runsStore } from "./runs.ts";
import { turnsReading, turnsStore } from "./turns.ts";
import { updatesReading, updatesStore } from "./updates.ts";

/** What the queue is called in what is said of it. */
const NOUN = "the queue";

/** What every connection to the queue does, whatever it may write besides. */
function actsOf(connection: Connection): Pick<QueueReading, "readAct" | "close"> {
  return {
    readAct: <T>(attempt: Attempt, work: () => T): T =>
      connection.said(() => connection.read(attempt, work)),
    close: () => connection.close(),
  };
}

/** The queue as its file gives it: the port, and the rows of containers that only the file has. */
export type QueueFile = StoredQueue & { readonly jobs: JobRows };

/** A reading of the queue: Factory of the one kind of connection that never writes. */
export function openReading(
  path: string,
  connections: Connections,
  busy: BusyAdvice,
): QueueReading {
  const connection = connections.open(path, {
    noun: NOUN,
    mode: "read",
    busy,
    schema: QUEUE_SCHEMA,
    create: false,
  });
  const db: Db = () => connection.handle;
  return {
    ...actsOf(connection),
    jobs: jobsReading(db),
    turns: turnsReading(db),
    runs: runsReading(db),
    history: historyReading(db),
    passes: passesReading(db),
    mode: modeReading(db),
    updates: updatesReading(db),
  };
}

/**
 * Factory of the queue that is written. `create` is for the life of the store: a store that writes makes the queue only
 * when it is that of `menisk run`, or of a `menisk mode` that sets one.
 * Any other command opens the queue that is there, and where there is none it works on an empty one that is
 * never written to disk, so that what it writes (the memory of the update check, a sweep that has nothing to
 * sweep) is lost with the process, and no other command makes the queue.
 */
export function openQueue(
  path: string,
  connections: Connections,
  { create = true } = {},
): QueueFile {
  const connection = connections.open(path, {
    noun: NOUN,
    mode: "write",
    busy: "none",
    schema: QUEUE_SCHEMA,
    create,
  });
  const db: Db = () => connection.handle;
  return {
    ...actsOf(connection),
    writeAct: <T>(attempt: Attempt, work: () => T): T =>
      connection.said(() => connection.write(attempt, work)),
    hasQueue: () => connection.said(() => connection.hasFile()),
    jobs: jobsStore(db),
    turns: turnsStore(db),
    runs: runsStore(db),
    history: historyStore(db),
    passes: passesStore(db),
    mode: modeStore(db),
    updates: updatesStore(db),
  };
}
