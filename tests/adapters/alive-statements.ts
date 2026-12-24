import { Database, type Statement } from "bun:sqlite";

/**
 * Makes every database that is queried keep one statement that nothing finalizes, as one made beside the door to the
 * statements would be. `held` counts them, `restore` puts Bun's `query` back.
 */
export function leaveStatementsAlive() {
  const { query } = Database.prototype;
  const alive = new Map<Database, Statement>();
  const replace = (value: unknown) => Object.defineProperty(Database.prototype, "query", { value });
  replace(function (this: Database, sql: string) {
    if (!alive.has(this)) {
      const statement = this.prepare("select 1");
      statement.get();
      alive.set(this, statement);
    }
    return query.call(this, sql);
  });
  return { held: () => alive.size, restore: () => replace(query) };
}
