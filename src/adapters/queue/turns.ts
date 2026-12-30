import type { RefusalKey } from "../../domain/refusal.ts";
import type { Turns, TurnsReading } from "../../domain/stored-queue.ts";
import { type Db, isMade } from "./queue-schema.ts";

/** A row of `refusal` as the table gives it. */
interface RefusalRow extends RefusalKey {
  sinceAt: number;
  sinceAwake: number | null;
  seenAt: number;
  seenAwake: number | null;
  weight: number;
}

export function turnsReading(db: Db): TurnsReading {
  return {
    servedAt(lane, session) {
      const row = db()
        .query<{ at: number }, [string, number]>(
          "select at from served where lane = ? and session = ?",
        )
        .get(lane, session);
      return row?.at ?? null;
    },
    refusals() {
      // A queue that no writer of this version has upgraded has no refusal.
      if (!isMade(db(), "refusal")) return [];
      return db()
        .query<RefusalRow, []>(
          `select lane, session, command_id as commandId, since_at as sinceAt, since_awake as sinceAwake,
             seen_at as seenAt, seen_awake as seenAwake, weight
           from refusal`,
        )
        .all()
        .map(({ sinceAt, sinceAwake, seenAt, seenAwake, ...row }) => ({
          ...row,
          since: { wall: sinceAt, awake: sinceAwake },
          seen: { wall: seenAt, awake: seenAwake },
        }));
    },
  };
}

export function turnsStore(db: Db): Turns {
  return {
    ...turnsReading(db),
    serve(lane, session, at) {
      db()
        .query("insert or replace into served (lane, session, at) values (?, ?, ?)")
        .run(lane, session, at);
    },
    keepRefusal({ lane, session, commandId, since, seen, weight }) {
      db()
        .query(
          `insert or replace into refusal
             (lane, session, command_id, since_at, since_awake, seen_at, seen_awake, weight)
           values (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(lane, session, commandId, since.wall, since.awake, seen.wall, seen.awake, weight);
    },
    endRefusal({ lane, session, commandId }) {
      db()
        .query("delete from refusal where lane = ? and session = ? and command_id = ?")
        .run(lane, session, commandId);
    },
  };
}
