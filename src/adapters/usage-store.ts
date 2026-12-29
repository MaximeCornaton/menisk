import type { Attempt } from "../domain/acts.ts";
import type { Call } from "../domain/call.ts";
import type { Conversation } from "./claude-transcripts.ts";
import type { Connection, Connections, Handle, Schema, Statements } from "./connections.ts";

const CREATE: Statements = [
  "create table if not exists transcript (path text primary key, next integer not null) strict",
  `create table if not exists conversation (
    id text primary key, session text not null, kind text not null,
    agent_type text not null, title text not null
  ) strict`,
  `create table if not exists call (
    id text primary key, conversation text not null, model text not null, fast integer not null,
    at integer not null, input integer not null, cache_read integer not null,
    cache_write_5m integer not null, cache_write_1h integer not null, output integer not null
  ) strict`,
  "create index if not exists call_conversation_at on call (conversation, at)",
];

const SCHEMA: Schema = { create: CREATE, steps: [] };

/** What the index is called in what is said of it. */
const NOUN = "the index of token usage";

interface CallRow {
  id: string;
  conversation: string;
  model: string;
  fast: number;
  at: number;
  input: number;
  cache_read: number;
  cache_write_5m: number;
  cache_write_1h: number;
  output: number;
}

/** A transcript the index does not hold is read from its start. */
const startOf = (next: number | undefined): number => next ?? 0;

/** The local index of past calls. It holds counts and titles, never the text of a conversation. */
export class UsageStore {
  readonly #connection: Connection;

  /** The index is made where it lies, by the first act: it is the one file that `menisk tokens` owns. */
  constructor(path: string, connections: Connections) {
    this.#connection = connections.open(path, {
      noun: NOUN,
      mode: "write",
      busy: "try again",
      schema: SCHEMA,
      create: true,
    });
  }

  get #db(): Handle {
    return this.#connection.handle;
  }

  /** One act: exclusive, the one process at a time. A held or deleted index is said in the words of the index. */
  act<T>(attempt: Attempt, work: () => T): T {
    return this.#connection.said(() => this.#connection.write(attempt, work));
  }

  /** Where the next read of each transcript the index holds starts. */
  nextReads(): (path: string) => number {
    const rows = this.#db
      .query<{ path: string; next: number }, []>("select path, next from transcript")
      .all();
    const held = new Map(rows.map((row) => [row.path, row.next]));
    return (path) => startOf(held.get(path));
  }

  /** Where the next read of this transcript starts. */
  nextRead(path: string): number {
    const row = this.#db
      .query<{ next: number }, [string]>("select next from transcript where path = ?")
      .get(path);
    return startOf(row?.next);
  }

  saveNextRead(path: string, next: number): void {
    this.#db.query("insert or replace into transcript (path, next) values (?, ?)").run(path, next);
  }

  /** An empty title never replaces a known one. */
  saveConversation(conversation: Conversation): void {
    this.#db
      .query(
        `insert into conversation (id, session, kind, agent_type, title)
         values ($id, $session, $kind, $agentType, $title)
         on conflict (id) do update set title = excluded.title where excluded.title <> ''`,
      )
      .run({ ...conversation });
  }

  /** A call is written once: a transcript repeats it for each block of the answer. */
  saveCall(call: Call): void {
    const { tokens } = call;
    this.#db
      .query(
        `insert into call values ($id, $conversation, $model, $fast, $at, $input, $cacheRead,
           $cacheWrite5m, $cacheWrite1h, $output)
         on conflict (id) do nothing`,
      )
      .run({
        id: call.id,
        conversation: call.conversation,
        model: call.model,
        fast: call.fast ? 1 : 0,
        at: call.at,
        ...tokens,
      });
  }

  /**
   * The calls made since `at`, and the last one each conversation made before it: that one tells
   * whether the first call of the window found its cache alive.
   */
  callsSince(at: number): Call[] {
    return this.#db
      .query<CallRow, { at: number }>(
        `select * from call where at >= $at
         union all
         select call.* from call join (
           select conversation, max(at) as at from call where at < $at group by conversation
         ) using (conversation, at)`,
      )
      .all({ at })
      .map((row) => ({
        id: row.id,
        conversation: row.conversation,
        model: row.model,
        fast: row.fast === 1,
        at: row.at,
        tokens: {
          input: row.input,
          cacheRead: row.cache_read,
          cacheWrite5m: row.cache_write_5m,
          cacheWrite1h: row.cache_write_1h,
          output: row.output,
        },
      }));
  }

  conversations(): Map<string, Conversation> {
    const rows = this.#db
      .query<Conversation, []>(
        "select id, session, kind, agent_type as agentType, title from conversation",
      )
      .all();
    return new Map(rows.map((row) => [row.id, row]));
  }

  close(): void {
    this.#connection.close();
  }
}
