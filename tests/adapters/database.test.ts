import { Database } from "bun:sqlite";
import { expect, setDefaultTimeout, test } from "bun:test";
import { mkdtempSync, readdirSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Place } from "../../src/adapters/connections.ts";
import { absence, fileIdOf, idOf, probeName } from "../../src/adapters/database.ts";
import { attemptOf, simulatedProcess } from "../support.ts";

setDefaultTimeout(60_000);

const SUPPORT = join(import.meta.dir, "..", "support.ts");
const PROCESSES = 4;
/** What the probe of the folder may add to an open of the queue, which every hook pays: a figure to be read, and a bound. */
const PROBE_CALLS = 200;
const PROBE_P95_MS = 25;
const SCHEMA = { create: ["create table if not exists one (id integer)"], steps: [] };
const QUEUE = { noun: "the queue", busy: "none", schema: SCHEMA } as const;
const READING: Place = { ...QUEUE, mode: "read", create: false };
const MAKING: Place = { ...QUEUE, mode: "write", create: true };

/** A folder that holds a queue, made and let go. */
function folderWithQueue(): { folder: string; file: string } {
  const folder = mkdtempSync(join(tmpdir(), "menisk-"));
  const file = join(folder, "queue.db");
  const writer = simulatedProcess().open(file, MAKING);
  writer.act(attemptOf(), () => undefined);
  writer.close();
  return { folder, file };
}

const probeFiles = (folder: string) =>
  readdirSync(folder).filter((name) => name.startsWith(".menisk-probe"));

test("the folder probe costs an open of the queue little, and leaves nothing in the folder", () => {
  const { folder, file } = folderWithQueue();
  const connections = simulatedProcess();
  const times = Array.from({ length: PROBE_CALLS }, () => {
    const start = performance.now();
    const reader = connections.open(file, READING);
    reader.hasFile();
    reader.close();
    return performance.now() - start;
  }).sort((a, b) => a - b);
  const p95 = times[Math.floor(PROBE_CALLS * 0.95)] ?? 0;
  console.log(
    `open of the queue: p50 ${(times[PROBE_CALLS / 2] ?? 0).toFixed(2)} ms, p95 ${p95.toFixed(2)} ms`,
  );
  expect(p95).toBeLessThan(PROBE_P95_MS);
  expect(probeFiles(folder)).toEqual([]);
  rmSync(folder, { recursive: true });
});

test("the processes that read the queue at once do not meet on the file of the folder probe", async () => {
  const { folder, file } = folderWithQueue();
  const script = `
    const { simulatedProcess } = await import(${JSON.stringify(SUPPORT)});
    const connections = simulatedProcess();
    await Bun.sleep(${Date.now() + 1500} - Date.now());
    for (let n = 0; n < ${PROBE_CALLS}; n++) {
      const reader = connections.open(${JSON.stringify(file)}, ${JSON.stringify(READING)});
      reader.hasFile();
      reader.close();
    }`;
  const readers = Array.from({ length: PROCESSES }, () =>
    Bun.spawn([process.execPath, "-e", script], { stderr: "inherit" }),
  );
  const codes = await Promise.all(readers.map((reader) => reader.exited));
  expect(codes).toEqual(Array(PROCESSES).fill(0));
  expect(probeFiles(folder)).toEqual([]);
  rmSync(folder, { recursive: true });
});

test("two processes have two probe files", () => {
  expect(probeName(1)).not.toBe(probeName(2));
  expect(probeName(process.pid)).toContain(String(process.pid));
});

test("what an open that found no file means, from the file before it and the one after", () => {
  expect(absence("1", undefined)).toEqual({ is: "no queue" });
  expect(absence("1", "2")).toEqual({ is: "replaced", by: "2" });
  // The same file before and after, and the open failed: it will not open the next time either.
  expect(absence("1", "1")).toEqual({ is: "same file" });
});

test("a reused inode is not the same file: the birth time tells them apart", () => {
  const file = { dev: 1n, ino: 7n, birthtimeNs: 100n };
  expect(idOf(file)).toBe(idOf({ ...file }));
  expect(idOf({ ...file, birthtimeNs: 200n })).not.toBe(idOf(file));
  expect(idOf({ ...file, dev: 2n })).not.toBe(idOf(file));
  expect(idOf({ ...file, ino: 8n })).not.toBe(idOf(file));
});

test("the id of a real file holds through a write from another connection and changes when another file takes its place", () => {
  const folder = mkdtempSync(join(tmpdir(), "menisk-"));
  const file = join(folder, "queue.db");
  try {
    const first = new Database(file, { strict: true });
    first.run("create table one (id integer)");
    first.close();
    const before = fileIdOf(file);
    expect(before).toBeDefined();
    const other = new Database(file, { strict: true });
    other.run("insert into one (id) values (1)");
    other.close();
    expect(fileIdOf(file)).toBe(before);
    // The first file is kept aside, not deleted, so the new one cannot reuse its inode on a system with no birth time.
    renameSync(file, `${file}.first`);
    new Database(file, { strict: true }).close();
    const after = fileIdOf(file);
    expect(after).toBeDefined();
    expect(after).not.toBe(before);
  } finally {
    rmSync(folder, { recursive: true });
  }
});
