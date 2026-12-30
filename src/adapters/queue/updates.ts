import type { UpdateCheck, Updates, UpdatesReading } from "../../domain/stored-queue.ts";
import { runEach } from "../connections.ts";
import { type Db, isMade, UPDATE_CHECK } from "./queue-schema.ts";

export function updatesReading(db: Db): UpdatesReading {
  return {
    updateCheck() {
      if (!isMade(db(), "update_check")) return undefined;
      return (
        db().query<UpdateCheck, []>("select asked_at as askedAt, latest from update_check").get() ??
        undefined
      );
    },
  };
}

export function updatesStore(db: Db): Updates {
  return {
    ...updatesReading(db),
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
