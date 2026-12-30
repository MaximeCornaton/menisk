import type { Choice } from "../../domain/mode.ts";
import type { ModeBook, ModeReading } from "../../domain/stored-queue.ts";
import { runEach } from "../connections.ts";
import { type Db, isMade, MODE } from "./queue-schema.ts";

export function modeReading(db: Db): ModeReading {
  return {
    chosenMode() {
      if (!isMade(db(), "mode")) return undefined;
      return (
        db().query<Choice, []>("select mode, chosen_at as chosenAt from mode").get() ?? undefined
      );
    },
  };
}

export function modeStore(db: Db): ModeBook {
  return {
    ...modeReading(db),
    chooseMode(mode, chosenAt) {
      runEach(db(), MODE);
      db()
        .query(
          `insert into mode (id, mode, chosen_at) values (1, ?, ?)
           on conflict (id) do update set mode = excluded.mode, chosen_at = excluded.chosen_at
           where mode.mode <> excluded.mode`,
        )
        .run(mode, chosenAt);
    },
  };
}
