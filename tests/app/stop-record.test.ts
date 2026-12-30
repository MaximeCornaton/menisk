import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openQueue } from "../../src/adapters/queue/queue-store.ts";
import { stopRecordOf } from "../../src/app/stop-record.ts";
import { Roster } from "../../src/domain/processes.ts";
import { StopLog } from "../../src/domain/stop-record.ts";
import { GONE_RUN, inAct, leftJob, ORIGIN, simulatedProcess, testActs } from "../support.ts";

test("a record is not taken while the queue is busy or cannot be written, and never fails the stop", () => {
  const folder = mkdtempSync(join(tmpdir(), "menisk-record-"));
  try {
    const path = join(folder, "queue.db");
    const store = openQueue(path, simulatedProcess());
    inAct(store, () => store.jobs.add(leftJob(0)));
    const record = stopRecordOf(store, testActs(), GONE_RUN);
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

// A queue file moved aside during a stop, then put back: the look in between meets a file with no row of the run.
test("a stop that met no row of its run is told again, and written once the row is there", () => {
  const store = openQueue(":memory:", simulatedProcess());
  const log = new StopLog(stopRecordOf(store, testActs(), GONE_RUN), new Roster());
  // As a row gives a moment back: the two clocks it keeps.
  const stop = { asked: { wall: ORIGIN.wall, awake: ORIGIN.awake }, killDue: null };
  inAct(store, () => store.jobs.stops());
  log.keep(stop);
  inAct(store, () => store.jobs.add(leftJob(0)));
  log.keep(stop);
  expect(inAct(store, () => [...store.jobs.stops().values()])).toEqual([{ ...stop, found: [] }]);
  store.close();
});
