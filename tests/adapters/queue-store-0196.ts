import { Database } from "bun:sqlite";

/**
 * What Menisk 0.19.6 does with its `served`, `refusal` and `history` tables: their schema and statements, frozen. It
 * keeps a date and a refusal for each of its two lanes. Never update it to follow the sources: it is the other process
 * the new one lives beside.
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

type Lane = "small" | "large";

export class Menisk0196 {
  readonly db: Database;

  constructor(path: string) {
    this.db = new Database(path, { strict: true });
    this.db.run("pragma busy_timeout = 10000");
    for (const statement of SCHEMA_0196) this.db.run(statement);
  }

  serve(lane: Lane, session: number, at: number): void {
    this.db
      .query("insert or replace into served (lane, session, at) values (?, ?, ?)")
      .run(lane, session, at);
  }

  refuse(lane: Lane, session: number, at: number): void {
    this.db
      .query(
        `insert or replace into refusal
           (lane, session, command_id, since_at, since_awake, seen_at, seen_awake, weight)
         values (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(lane, session, "build", at, at, at, at, 9);
  }

  /** What it reads of its two tables: every date and every refusal, by lane. */
  kept(): unknown[] {
    return ["served", "refusal"].map((table) =>
      this.db.query(`select lane, session from ${table} order by lane, session`).all(),
    );
  }

  servedAt(lane: Lane, session: number): number | undefined {
    return this.db
      .query<{ at: number }, [string, number]>(
        "select at from served where lane = ? and session = ?",
      )
      .get(lane, session)?.at;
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
