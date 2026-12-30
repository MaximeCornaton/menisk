/**
 * The whole vocabulary of what Menisk prints. A command builds a `Doc` from its data and returns it: it never
 * pads, colours, shortens or chooses a unit. The two renderers (`person.ts`, `pipe.ts`) write each block and
 * each kind of value, once.
 */

import type { JobMemory } from "../../domain/memory.ts";

/**
 * What a size is when it is not a plain measure: `expected` is what a waiting job is expected to need, not measured
 * yet; `minimum` is what is told of processes that need that much at least.
 */
export type SizeMark = "expected" | "minimum";

/** A fact with a unit, or a thing with a look of its own. Each renderer knows how to write each kind. */
export type Value =
  | { t: "text"; v: string }
  /** Something the person types: a command, a flag. */
  | { t: "name"; v: string }
  | { t: "duration"; ms: number }
  | { t: "size"; gb: number; mark: SizeMark | undefined }
  /** `estimated`: it holds a price that is not the one of what was paid for. */
  | { t: "money"; usd: number; estimated: boolean }
  | { t: "count"; n: number }
  /** A number of tokens: 142000 reads 142k. */
  | { t: "tokens"; n: number }
  | { t: "minutes"; n: number }
  | { t: "percent"; n: number; of: number }
  /** A shell command: a long one is cut in the middle, where the end still tells it. */
  | { t: "command"; line: string }
  /** Shown as the name of the project; its parent is added only where two share a name. */
  | { t: "folder"; path: string }
  /** Shown with `~` for the home. */
  | { t: "path"; path: string }
  /** An identifier, cut short for a person. */
  | { t: "id"; v: string }
  /** `name` is what the agent calls it, when Menisk can know. */
  | { t: "session"; pid: number; name: string | undefined }
  | { t: "state"; is: "running" | "waiting" | "priority"; place: number }
  /** The places of waiting jobs in their lane, in the order given: 2 and 5 read 2nd, 5th; 2 to 4 read 2nd to 4th. */
  | { t: "places"; n: readonly number[] }
  /** No value: a dash. */
  | { t: "none" }
  /** A value that exists and that Menisk could not read: a question mark, never counted as 0. */
  | { t: "unknown" };

export type Kind = Value["t"];

/** Prose with typed values inside: `["needs about ", v.size(4)]`. */
export type Inline = readonly (string | Value)[];

export interface Column {
  /** The head for a person. */
  head: string;
  /** The head in a pipe: one lowercase word. */
  key: string;
  /** The kind of every cell, which decides alignment. */
  of: Kind;
  /** Takes the room that is left; at most one for a table. */
  flex?: boolean;
  /** Leaves when the line is too wide: the higher the number, the sooner. */
  drop?: number;
  /** The sentence of the legend that explains the column, told only while it is drawn. */
  means?: string;
}

export type Row = readonly Value[];

/** One line of the key of a bar: the part it names, what is reserved for it, and what it uses now. */
export interface BarKey {
  name: Value;
  reserved: Value;
  /** Nothing for what is not used by a process (the free memory). */
  used?: Value;
  /** What the part is a share of, dim after the numbers. */
  of?: Value;
}

/** One part of a bar: `gb` of the memory, drawn as `look`, and its line in the key (none for a part left unnamed). */
interface BarPart {
  gb: number;
  /** `job` is one that runs, `free` is what nothing uses, `small` is the share of the small jobs that runs. */
  look: "job" | "free" | "small";
  key?: BarKey;
}

/** What a step stands for. Each is told by a sign as well as by colour; `more` has no sign. */
export type Mark = "passed" | "failed" | "running" | "waiting" | "you" | "more";

/** One line of a thread: a sign, a name, and facts about it (a time, a place, what it waits for). */
export interface Step {
  mark: Mark;
  /** A kind of command in words, or the line of a command, which is cut in its middle. */
  name: Value;
  facts: Inline;
}

export interface Fact {
  /** A label is dim text, or a value (a name) in its own look. */
  label: string | Value;
  text: Inline;
  /** A mark before the label: done, or needs attention. */
  mark?: "done" | "attention";
  /** Lines below, dim, under the text. */
  detail?: readonly Inline[];
}

export type Block =
  /** The first line: the answer. */
  | { kind: "summary"; text: Inline; tone: "plain" | "good" }
  /** A heading: what follows belongs to it. */
  | { kind: "section"; title: string; aside: Inline }
  /** Aligned labels and their text. */
  | { kind: "facts"; rows: readonly Fact[] }
  | { kind: "table"; columns: readonly Column[]; rows: readonly Row[] }
  /** A bar cut into parts, in the order they are given, with its key in columns under it: `hidden` is the number of key lines left out. */
  | { kind: "bar"; parts: readonly BarPart[]; hidden: number }
  /** One thread of work: what a session did, what runs for it, and what it waits for, side by side or stacked. */
  | {
      kind: "thread";
      title: Value;
      done: readonly Step[];
      now: readonly Step[];
      next: readonly Step[];
    }
  /** Secondary, dim. */
  | { kind: "note"; text: Inline }
  /** Needs attention; it sticks to the summary above it. */
  | { kind: "warning"; text: Inline }
  /** What the columns drawn mean (`Column.means`). It never carries a fact: a pipe leaves it out, as the signs. */
  | { kind: "legend" }
  /** The legend of the signs (`~`, `+`, `?`); which it explains: docs/internals.md, the live screen and the plain output. */
  | { kind: "signs" };

export type Doc = readonly Block[];

/** What a command that prints gives back: the text, and the same data for `--json` when it has one. */
export interface Report {
  doc: Doc;
  json?: unknown;
}

/** The kinds of value, as builders: a command reads as data. */
export const v = {
  text: (text: string): Value => ({ t: "text", v: text }),
  name: (text: string): Value => ({ t: "name", v: text }),
  duration: (ms: number): Value => ({ t: "duration", ms }),
  size: (gb: number): Value => ({ t: "size", gb, mark: undefined }),
  expected: (gb: number): Value => ({ t: "size", gb, mark: "expected" }),
  /** What processes hold: a minimum when the system does not tell of all of them. */
  used: ({ gb, complete }: JobMemory): Value => ({
    t: "size",
    gb,
    mark: complete ? undefined : "minimum",
  }),
  money: (usd: number, estimated = false): Value => ({ t: "money", usd, estimated }),
  count: (n: number): Value => ({ t: "count", n }),
  tokens: (n: number): Value => ({ t: "tokens", n }),
  minutes: (n: number): Value => ({ t: "minutes", n }),
  percent: (n: number, of: number): Value => ({ t: "percent", n, of }),
  command: (line: string): Value => ({ t: "command", line }),
  folder: (path: string): Value => ({ t: "folder", path }),
  path: (path: string): Value => ({ t: "path", path }),
  id: (text: string): Value => ({ t: "id", v: text }),
  session: (pid: number, name?: string): Value => ({ t: "session", pid, name }),
  state: (is: "running" | "waiting" | "priority", place = 0): Value => ({ t: "state", is, place }),
  places: (n: readonly number[]): Value => ({ t: "places", n }),
  none: (): Value => ({ t: "none" }),
  unknown: (): Value => ({ t: "unknown" }),
};

/** The blocks, as builders. */
export const b = {
  summary: (text: Inline, tone: "plain" | "good" = "plain"): Block => ({
    kind: "summary",
    text,
    tone,
  }),
  section: (title: string, aside: Inline = []): Block => ({ kind: "section", title, aside }),
  facts: (rows: readonly Fact[]): Block => ({ kind: "facts", rows }),
  /** Every row has a value under each column: a table is read the same in a pipe and by a person. */
  table: (columns: readonly Column[], rows: readonly Row[]): Block => {
    for (const [at, row] of rows.entries())
      if (row.length !== columns.length)
        throw new Error(
          `row ${at} of a table has ${row.length} values for ${columns.length} columns`,
        );
    return { kind: "table", columns, rows };
  },
  bar: (parts: readonly BarPart[], hidden = 0): Block => ({ kind: "bar", parts, hidden }),
  thread: (
    title: Value,
    steps: { done: readonly Step[]; now: readonly Step[]; next: readonly Step[] },
  ): Block => ({ kind: "thread", title, ...steps }),
  note: (text: Inline): Block => ({ kind: "note", text }),
  warning: (text: Inline): Block => ({ kind: "warning", text }),
  legend: (): Block => ({ kind: "legend" }),
  signs: (): Block => ({ kind: "signs" }),
};
