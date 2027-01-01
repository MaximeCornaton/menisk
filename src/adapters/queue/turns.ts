import type { RefusalKey } from "../../domain/refusal.ts";
import type { Turns, TurnsReading } from "../../domain/stored-queue.ts";
import { type Db, isMade } from "./queue-schema.ts";

/** A row of `hold` as the table gives it. */
interface HoldRow extends RefusalKey {
  sinceAt: number;
  sinceAwake: number | null;
  seenAt: number;
  seenAwake: number | null;
  weight: number;
}

export function turnsReading(db: Db): TurnsReading {
  return {
    // A queue that no writer of this version has opened has neither table, and a read makes none.
    servedAt(session) {
      if (!isMade(db(), "turn")) return null;
      const row = db()
        .query<{ at: number }, [number]>("select at from turn where session = ?")
        .get(session);
      return row?.at ?? null;
    },
    refusals() {
      if (!isMade(db(), "hold")) return [];
      return db()
        .query<HoldRow, []>(
          `select session, command_id as commandId, since_at as sinceAt, since_awake as sinceAwake,
             seen_at as seenAt, seen_awake as seenAwake, weight
           from hold`,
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
    serve(session, at) {
      db().query("insert or replace into turn (session, at) values (?, ?)").run(session, at);
    },
    keepRefusal({ session, commandId, since, seen, weight }) {
      db()
        .query(
          `insert or replace into hold
             (session, command_id, since_at, since_awake, seen_at, seen_awake, weight)
           values (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(session, commandId, since.wall, since.awake, seen.wall, seen.awake, weight);
    },
    endRefusal({ session, commandId }) {
      db().query("delete from hold where session = ? and command_id = ?").run(session, commandId);
    },
  };
}
