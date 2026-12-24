import { afterEach, beforeEach, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Busy, NoAnswer, Unsupported } from "../../src/adapters/no-answer.ts";
import { UsageStore } from "../../src/adapters/usage-store.ts";
import { blocking } from "../../src/app/while-busy.ts";
import { ACT_WAITS, type ActTable } from "../../src/domain/acts.ts";
import { HELD_FILES_MOVE } from "../platform.ts";
import { inUsageAct, simulatedProcess, testActs } from "../support.ts";
import { holdLock } from "./holder.ts";

setDefaultTimeout(60_000);

/** A usage act that waits for the lock for a short while, so that a test that finds it held does not wait long. */
const SHORT_TABLE: ActTable = { ...ACT_WAITS, usage: { ...ACT_WAITS.usage, wait: 200 } };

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

test("a usage act excludes the act of another process: it is told busy, in the words of the index", async () => {
  inUsageAct(store, () => store.nextRead("a.jsonl"));
  const holder = await holdLock(file);
  try {
    expect(() =>
      testActs({ table: SHORT_TABLE }).run("usage", (act) =>
        blocking(act, (attempt) => store.act(attempt, () => store.nextRead("a.jsonl"))),
      ),
    ).toThrow(new Busy("the index of token usage is busy, try again in a moment"));
  } finally {
    await holder.release();
  }
  expect(inUsageAct(store, () => store.nextRead("a.jsonl"))).toBe(0);
});

test.skipIf(!HELD_FILES_MOVE)(
  "an index that was deleted under its command is told gone, in the words of the index",
  () => {
    inUsageAct(store, () => store.nextRead("a.jsonl"));
    rmSync(file);
    expect(() => inUsageAct(store, () => store.nextRead("a.jsonl"))).toThrow(
      new NoAnswer("the index of token usage was deleted"),
    );
    expect(inUsageAct(store, () => store.nextRead("a.jsonl"))).toBe(0);
  },
);

test("an index that cannot be used is told as the index, never as the queue", () => {
  writeFileSync(file, "this is not a database, and is long enough to be read as a header");
  expect(() => inUsageAct(store, () => store.nextRead("a.jsonl"))).toThrow(
    new Unsupported("the index of token usage cannot be used (SQLITE_NOTADB)"),
  );
});
