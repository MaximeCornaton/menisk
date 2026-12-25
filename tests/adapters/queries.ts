import { Database } from "bun:sqlite";

/** Has `seen` told of every query of every database, before it is made. Returns what puts Bun's `query` back. */
export function onEachQuery(seen: (db: Database, sql: string) => void): () => void {
  const { query } = Database.prototype;
  const replace = (value: unknown) => Object.defineProperty(Database.prototype, "query", { value });
  replace(function (this: Database, sql: string) {
    seen(this, sql);
    return query.call(this, sql);
  });
  return () => void replace(query);
}
