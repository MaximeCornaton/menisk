import { Database } from "bun:sqlite";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openQueue } from "../../src/adapters/queue/queue-store.ts";
import { chooseMode, modeStatus } from "../../src/app/mode.ts";
import type { Mode } from "../../src/domain/mode.ts";
import type { StoredQueue } from "../../src/domain/stored-queue.ts";
import { inAct, SENSED, simulatedProcess, testActs } from "../support.ts";

let folder: string;
let path: string;
let store: StoredQueue;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "menisk-"));
  path = join(folder, "queue.db");
  store = openQueue(path, simulatedProcess());
});
afterEach(() => {
  store.close();
  rmSync(folder, { recursive: true });
});

/** 16 GB: the jobs book 13.6 in balanced and 16 in full. */
const LENDS = SENSED;
const KILLS = { ...SENSED, lendsMemory: false };

const told = (facts = LENDS, now = 0) =>
  testActs().run("mode", (act) => modeStatus(store, act, facts, now));
const choose = (mode: Mode, now = 0, facts = LENDS) =>
  testActs().run("mode", (act) => chooseMode(store, act, facts, mode, now));

test("balanced until a mode is chosen, then the last choice, with its age", () => {
  expect(told()).toEqual({ memory: 13.6, mode: undefined });
  expect(choose("full", 1_000)).toBe(16);
  expect(told(LENDS, 5_000)).toEqual({
    memory: 16,
    mode: { name: "full", since: 1_000, age: 4_000 },
  });
  expect(choose("balanced", 8_000)).toBe(13.6);
  expect(told()).toEqual({ memory: 13.6, mode: undefined });
  choose("full", 9_000);
  expect(told(LENDS, 9_000).mode?.since).toBe(9_000);
});

test("the mode already in force keeps the date it was chosen at", () => {
  choose("full", 1_000);
  choose("full", 7_000);
  expect(told(LENDS, 7_000).mode).toEqual({ name: "full", since: 1_000, age: 6_000 });
});

test("a system that kills never gets the full budget, even with full stored", () => {
  choose("full");
  expect(told(KILLS)).toEqual({ memory: 13.6, mode: undefined });
});

test("a system that kills is not given full to keep", () => {
  expect(choose("full", 0, KILLS)).toBe("not offered");
  expect(inAct(store, () => store.mode.chosenMode())).toBeUndefined();
});

test("a word this menisk does not know reads as balanced", () => {
  choose("full");
  const other = new Database(path);
  other.run("update mode set mode = 'turbo'");
  other.close();
  expect(told()).toEqual({ memory: 13.6, mode: undefined });
});
