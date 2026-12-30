import { PASS_LIFE } from "../../domain/pass-life.ts";
import { recentWindow } from "../../domain/retention.ts";
import type { Passes } from "../../domain/stored-queue.ts";
import { type Db, recentSql, removeStale } from "./queue-schema.ts";

export function passesStore(db: Db): Passes {
  return {
    hasPassed(content, now) {
      const { since, until } = recentWindow(PASS_LIFE, now);
      const pass = db()
        .query(`select 1 from pass where content = ?1 and ${recentSql("at", "?2", "?3")}`)
        .get(content, since, until);
      return pass !== null;
    },
    savePass(content, now) {
      db().query("insert or replace into pass (content, at) values (?, ?)").run(content, now);
      removeStale(db(), "pass", recentWindow(PASS_LIFE, now));
    },
    forgetPass(content) {
      db().query("delete from pass where content = ?").run(content);
    },
  };
}
