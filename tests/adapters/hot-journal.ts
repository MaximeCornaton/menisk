import { Database } from "bun:sqlite";
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { SCHEMA_V1 } from "./queue-store-v1.ts";

/** Rows enough that a transaction with a tiny cache writes pages into the file before it ends. */
const SPILLED_ROWS = 20_000;

/**
 * What a program that died in a write leaves at `file`: the queue with pages of a transaction in it, and its journal,
 * which holds the pages as they were. Made by copying both while that transaction is open, so that no lock holds them.
 */
export function leaveHotJournal(file: string): void {
  const origin = `${file}.origin`;
  const db = new Database(origin, { strict: true });
  db.run(SCHEMA_V1);
  db.run("pragma cache_spill = 1; pragma cache_size = -4");
  db.run("begin");
  for (let row = 0; row < SPILLED_ROWS; row++)
    db.run("insert into pass (content, at) values (?, ?)", [`pass ${row}`, row]);
  // Written over the file, not copied to a new one, so that whoever has it open still has this file.
  writeFileSync(file, readFileSync(origin));
  cpSync(`${origin}-journal`, `${file}-journal`);
  db.run("rollback");
  db.close();
  rmSync(origin);
}
