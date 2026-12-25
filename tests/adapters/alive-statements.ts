import type { Database, Statement } from "bun:sqlite";
import { onEachQuery } from "./queries.ts";

/**
 * Makes every database that is queried keep one statement that nothing finalizes, as one made beside the door to the
 * statements would be. `held` counts them, `restore` puts Bun's `query` back.
 */
export function leaveStatementsAlive() {
  const alive = new Map<Database, Statement>();
  const restore = onEachQuery((db) => {
    if (!alive.has(db)) {
      const statement = db.prepare("select 1");
      statement.get();
      alive.set(db, statement);
    }
  });
  return { held: () => alive.size, restore };
}
