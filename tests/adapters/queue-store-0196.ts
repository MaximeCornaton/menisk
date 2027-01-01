import { Database } from "bun:sqlite";

/**
 * What Menisk 0.19.6 does with what one queue replaced: the schema and the statements of its `served`, `refusal` and
 * `history` tables, frozen. Never update it to follow the sources: it is the other process the new one lives beside.
 * This version makes neither of its two tables, and a command of 0.19.6 that waits dies without them.
 */
const SCHEMA_0196 = [
  `create table if not exists served (
    lane text not null, session integer not null, at integer not null, primary key (lane, session)
  ) strict`,
  `create table if not exists refusal (
    lane text not null, session integer not null, command_id text not null,
    since_at integer not null, since_awake integer, seen_at integer not null, seen_awake integer,
    weight real not null,
    primary key (lane, session, command_id)
  ) strict`,
];

export class Menisk0196 {
  readonly db: Database;

  constructor(path: string) {
    this.db = new Database(path, { strict: true });
    this.db.run("pragma busy_timeout = 10000");
    for (const statement of SCHEMA_0196) this.db.run(statement);
  }

  serve(session: number, at: number): void {
    this.db
      .query("insert or replace into served (lane, session, at) values (?, ?, ?)")
      .run("large", session, at);
  }

  refuse(session: number, at: number): void {
    this.db
      .query(
        `insert or replace into refusal
           (lane, session, command_id, since_at, since_awake, seen_at, seen_awake, weight)
         values (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run("large", session, "build", at, at, at, at, 9);
  }

  /** The two rows it keeps for its own waits. */
  kept(): unknown[] {
    return ["served", "refusal"].map((table) =>
      this.db.query(`select lane, session from ${table}`).all(),
    );
  }

  /** Its insert of a row of history: it names the lane. */
  remember(at: number): void {
    this.db
      .query(
        `insert into history (at, task, class, lane, outcome, waited, ran, estimate)
         values (?, 't', 'c', 'small', 'passed', 7, 9, 1)`,
      )
      .run(at);
  }

  /** The columns its `menisk history` reads, the lane among them. */
  history(): unknown[] {
    return this.db.query("select class, lane, outcome, waited from history order by at").all();
  }

  close(): void {
    this.db.close();
  }
}
