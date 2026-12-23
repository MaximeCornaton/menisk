import { afterEach, beforeEach, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LockBusy } from "../../src/adapters/connections.ts";
import { UsageStore } from "../../src/adapters/usage-store.ts";
import { blocking } from "../../src/app/while-busy.ts";
import { ACT_WAITS, type ActTable } from "../../src/domain/acts.ts";
import { inUsageAct, simulatedProcess, testActs } from "../support.ts";
import { holdLock } from "./holder.ts";

setDefaultTimeout(60_000);

/** A usage act that waits for the lock for a short while, so that a test that finds it held does not wait long. */
const SHORT_TABLE: ActTable = { ...ACT_WAITS, usage: { executor: "blocking", wait: 200 } };

let folder: string;
let file: string;
let store: UsageStore;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "menisk-usage-"));
  file = join(folder, "usage.db");
  store = new UsageStore(file, simulatedProcess());
});
afterEach(() => {
  store.close();
  rmSync(folder, { recursive: true });
});

test("the index of a machine that has none is made by its first act, with its tables", () => {
  expect(existsSync(file)).toBe(false);
  expect(inUsageAct(store, () => store.nextRead("a.jsonl"))).toBe(0);
  expect(existsSync(file)).toBe(true);
  inUsageAct(store, () => store.saveNextRead("a.jsonl", 12));
  expect(inUsageAct(store, () => store.nextRead("a.jsonl"))).toBe(12);
});

test("a usage act excludes the act of another process: it is busy as a connection says it, not as a queue", async () => {
  inUsageAct(store, () => store.nextRead("a.jsonl"));
  const holder = await holdLock(file);
  try {
    expect(() =>
      testActs({ table: SHORT_TABLE }).run("usage", (act) =>
        blocking(act, (attempt) => store.act(attempt, () => store.nextRead("a.jsonl"))),
      ),
    ).toThrow(LockBusy);
  } finally {
    await holder.release();
  }
  expect(inUsageAct(store, () => store.nextRead("a.jsonl"))).toBe(0);
});
