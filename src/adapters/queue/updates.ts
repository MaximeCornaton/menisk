import type { UpdateCheck, Updates } from "../../domain/stored-queue.ts";
import { runEach } from "../connections.ts";
import { type Db, isMade, UPDATE_CHECK } from "./queue-schema.ts";

export function updatesStore(db: Db): Updates {
  return {
    updateCheck() {
      // A queue that never asked has no table, and a read makes none.
      if (!isMade(db(), "update_check")) return undefined;
      return (
        db().query<UpdateCheck, []>("select asked_at as askedAt, latest from update_check").get() ??
        undefined
      );
    },
    saveUpdateCheck(askedAt, latest) {
      runEach(db(), UPDATE_CHECK);
      db()
        .query(
          `insert into update_check (id, asked_at, latest) values (1, $askedAt, $latest)
           on conflict (id) do update set asked_at = excluded.asked_at,
             latest = coalesce(excluded.latest, latest)`,
        )
        .run({ askedAt, latest });
    },
  };
}
