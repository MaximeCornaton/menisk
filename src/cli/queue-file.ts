/**
 * The factory of the queue of this machine: which file it is and the connections of the process are said here, and a
 * command only says whether it writes. A reader makes nothing: the hook and `explain` take no other.
 */

import type { BusyAdvice } from "../adapters/connections.ts";
import { openQueue, openReading } from "../adapters/queue/queue-store.ts";
import type { QueueReading, StoredQueue } from "../domain/stored-queue.ts";
import { meniskFile } from "./menisk-file.ts";
import { processConnections } from "./process-acts.ts";

const queuePath = () => meniskFile("queue.db");

export const queueReader = (busy: BusyAdvice): QueueReading =>
  openReading(queuePath(), processConnections, busy);

export const queueStore = (options?: { create: boolean }): StoredQueue =>
  openQueue(queuePath(), processConnections, options);
