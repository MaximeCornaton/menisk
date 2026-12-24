import { clock } from "../adapters/clock.ts";
import { Connections } from "../adapters/connections.ts";
import { system } from "../adapters/system.ts";
import { ACT_WAITS, type ActName, Acts, type RecordedLike } from "../domain/acts.ts";
import { isRecorded, NO_RECORD, type WaitRecord } from "../domain/wait-record.ts";
import { waitRecordFolder } from "./wait-record-folder.ts";

/**
 * The connections of this process: every command that opens the queue or the usage index does it through them, so
 * that a file has one connection per process (see `Connections`).
 */
export const processConnections = new Connections({ system });

/** Loaded only by a process that records, so that the hook never loads it. */
async function fileRecord(): Promise<WaitRecord> {
  const { fileWaitRecord } = await import("../adapters/wait-record.ts");
  return fileWaitRecord(waitRecordFolder());
}

/**
 * The acts of this process: the table of waits of the program, run on the real clock. The one place that makes them.
 * `about` is an act of the command: the table says whether this process records, and then the waits are counted in the
 * record, written when the process ends.
 */
export async function processActs<N extends ActName>(about: N): Promise<Acts<RecordedLike<N>>> {
  const recorded = isRecorded(ACT_WAITS[about]);
  const record = recorded ? await fileRecord() : NO_RECORD;
  const acts = new Acts<RecordedLike<N>>({ table: ACT_WAITS, clock, record });
  if (recorded) process.on("exit", () => acts.flush());
  return acts;
}
