import { PASS_LIFE } from "../../domain/pass-life.ts";
import type { Passes, PassesReading } from "../../domain/stored-queue.ts";
import type { Db } from "./queue-schema.ts";

export function passesReading(db: Db): PassesReading {
  return {
    hasPassed(content, now) {
      const pass = db()
        .query("select 1 from pass where content = ? and at > ?")
        .get(content, now - PASS_LIFE);
      return pass !== null;
    },
  };
}

export function passesStore(db: Db): Passes {
  return {
    ...passesReading(db),
    savePass(content, now) {
      db().query("insert or replace into pass (content, at) values (?, ?)").run(content, now);
      db()
        .query("delete from pass where at <= ?")
        .run(now - PASS_LIFE);
    },
    forgetPass(content) {
      db().query("delete from pass where content = ?").run(content);
    },
  };
}
