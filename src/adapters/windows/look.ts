import { mayBeChildOf } from "../../domain/processes.ts";
import type { ProcessLook } from "../../domain/system.ts";
import { NoAnswer } from "../no-answer.ts";
import {
  FIRST_SNAPSHOT,
  grownSnapshot,
  type ProcessRecord,
  processesOf,
  STATUS_INFO_LENGTH_MISMATCH,
  STATUS_SUCCESS,
  startText,
  statusOf,
} from "./parse.ts";

/** Every process that lives, by pid. */
export type Processes = Map<number, ProcessRecord>;

/** The list can grow between two reads, so a read is tried again, but not for ever. */
const MAX_SNAPSHOT_TRIES = 5;

/**
 * A class, since it owns state (the size). Reads the list of the processes of Windows: `query` fills a buffer and gives the status of the call (and, in
 * `needed`, the size it wants when the buffer is too small). The size that last fitted is kept, so that a machine
 * with many processes asks for it once, and never less.
 */
export class SnapshotReader {
  #size = FIRST_SNAPSHOT;

  constructor(private readonly query: (bytes: Uint8Array, needed: Uint32Array) => number) {}

  read(): Processes {
    for (let tries = 0; tries < MAX_SNAPSHOT_TRIES; tries++) {
      const bytes = new Uint8Array(this.#size);
      const needed = new Uint32Array(1);
      const status = statusOf(this.query(bytes, needed));
      if (status === STATUS_SUCCESS)
        return new Map(processesOf(bytes).map((record) => [record.pid, record]));
      if (status !== STATUS_INFO_LENGTH_MISMATCH) break;
      // The list grew while it was read: ask again with room for what Windows now says, and a margin.
      this.#size = grownSnapshot(this.#size, needed[0] ?? 0);
    }
    throw new NoAnswer("Windows does not list the processes");
  }
}

/**
 * A look at the processes of Windows: one snapshot, read at the first question and kept for this look only, so
 * that the pid, the parent, the start and the memory that it tells are of one instant. A look is never reused:
 * the next act makes its own (see `System.look`).
 */
export function windowsLook(read: () => Processes, pathOf: (pid: number) => string): ProcessLook {
  let snapshot: Processes | undefined;
  const listed = (): Processes => {
    snapshot ??= read();
    return snapshot;
  };
  return {
    processes: () =>
      [...listed().values()].map(({ pid, parent, born }) => {
        const older = listed().get(parent);
        // A parent that has ended or is not ours to open cannot be vouched for: it is no parent.
        const vouched = older !== undefined && mayBeChildOf(startText(born), startText(older.born));
        return { pid, parent: vouched ? parent : 0 };
      }),
    startOf: (pid) => {
      const record = listed().get(pid);
      return record && startText(record.born);
    },
    pathOf,
    // Another process's folder is only in its PEB on Windows, which Menisk does not read: it is never told.
    cwdOf: () => undefined,
    memoryOf: (pid) => listed().get(pid)?.privateBytes ?? 0,
  };
}
