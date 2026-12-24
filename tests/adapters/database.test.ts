import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdtempSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { absence, fileIdOf, idOf } from "../../src/adapters/database.ts";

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
