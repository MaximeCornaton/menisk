import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { QueueStore } from "../../src/adapters/queue-store.ts";
import { stopRecordOf } from "../../src/app/stop-record.ts";
import { inAct, ORIGIN, simulatedProcess, testActs } from "../support.ts";

test("a record is not taken while the queue is busy or cannot be written, and never fails the stop", () => {
  const folder = mkdtempSync(join(tmpdir(), "menisk-record-"));
  try {
    const path = join(folder, "queue.db");
    const store = new QueueStore(path, simulatedProcess());
    inAct(store, () => store.stops());
    const record = stopRecordOf(store, testActs(), 1);
    const stop = { asked: ORIGIN, killDue: null, found: [] };
    const other = new Database(path);
    other.run("begin exclusive");
    const busy = record.keep(stop);
    other.run("commit");
    const free = record.keep(stop);
    other.run("drop table job_stop");
    const broken = record.keep(stop);
    other.close();
    store.close();
    expect([busy, free, broken]).toEqual([false, true, false]);
  } finally {
    rmSync(folder, { recursive: true });
  }
});
