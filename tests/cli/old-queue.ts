import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { HISTORY_V1, SCHEMA_V1 } from "../adapters/queue-store-v1.ts";
import type { TestMachine } from "./machine.ts";

/** The queue of v0.1.1, the oldest one a current program still opens, with one command ended in its history. */
export function writeOldQueue(machine: TestMachine): void {
  const folder = join(machine.home, ".menisk");
  mkdirSync(folder, { recursive: true });
  const db = new Database(join(folder, "queue.db"), { strict: true });
  db.run(SCHEMA_V1);
  db.run(HISTORY_V1);
  db.run(
    "insert into history (at, task, class, lane, outcome, waited, ran, peak, estimate) values (1, 'task', 'tests', 'small', 'passed', 0, 1, 1, 1)",
  );
  db.close();
}
