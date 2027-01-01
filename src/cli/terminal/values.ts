/**
 * The one home of every unit and every number format. A value is written the same wherever it appears:
 * for a person (spaces, thousands separators) and for a pipe (compact, nothing to split on but the line).
 */

import { asRead, GB_DECIMALS } from "../../domain/memory.ts";
import { SECOND } from "../../domain/units.ts";
import type { Block, Doc, Inline, Kind, SizeMark, Step, Value } from "./blocks.ts";

type Mode = "person" | "pipe";

/** What a renderer knows of where it writes. */
export interface Context {
  /** The width of a line for a person. */
  columns: number;
  color: boolean;
  /** Whether `…` and `✓` can be drawn. */
  unicode: boolean;
  home: string;
  /** The name of a folder: the project. */
  project: (folder: string) => string;
}

/** The kinds that are numbers: they line up on their right edge. */
export const NUMBERS: ReadonlySet<Kind> = new Set<Kind>([
  "duration",
  "size",
  "money",
  "count",
  "tokens",
  "minutes",
  "percent",
  "unknown",
]);

const two = (n: number) => String(n).padStart(2, "0");

/** A number that is not one (NaN, infinite) is unknown and reads `-`; a negative one reads as 0. */
const known = (n: number) => Number.isFinite(n);
const atLeastZero = (n: number) => Math.max(0, n);
const UNKNOWN = "-";
/** Before a figure that is expected or estimated, not measured. */
const ESTIMATE = "~";
/** A value that exists and that is not known. */
const NOT_READ = "?";

/** 4 s reads 4s, 252 s reads 4m 12s, 3 h 5 min reads 3h 05m. */
export function duration(ms: number, mode: Mode): string {
  if (!known(ms)) return UNKNOWN;
  const seconds = Math.round(atLeastZero(ms) / SECOND);
  const gap = mode === "person" ? " " : "";
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m${gap}${two(seconds % 60)}s`;
  return `${Math.floor(minutes / 60)}h${gap}${two(minutes % 60)}m`;
}

/** 30 reads 30, 0.1 reads 0.1: under 10 minutes one decimal is kept, so a short limit is not shown as 0. */
const wholeOrTenths = (n: number) =>
  n < 10 ? String(Math.round(n * 10) / 10) : String(Math.round(n));

/** 4 reads 4.0 GB, ~4.0 GB when the job has not been measured yet, and 4.0 GB+ when it is that at least. */
export function size(gb: number, mode: Mode, mark?: SizeMark): string {
  if (!known(gb)) return UNKNOWN;
  const figure = asRead(atLeastZero(gb)).toFixed(GB_DECIMALS);
  return `${mark === "expected" ? ESTIMATE : ""}${figure}${mode === "person" ? " " : ""}GB${mark === "minimum" ? "+" : ""}`;
}

const thousands = (n: number, mode: Mode) => {
  if (!known(n)) return UNKNOWN;
  const whole = Math.round(atLeastZero(n));
  return mode === "person" ? whole.toLocaleString("en-US") : String(whole);
};

/** Cents under $100, whole dollars above. */
export const money = (usd: number, mode: Mode, estimated = false) => {
  if (!known(usd)) return UNKNOWN;
  const owed = atLeastZero(usd);
  const figure = owed < 100 ? owed.toFixed(2) : thousands(owed, mode);
  return `${estimated ? ESTIMATE : ""}$${figure}`;
};

/** Never 0% for something, never 100% for almost all, and no figure for a share of nothing. */
export function percent(n: number, of: number): string {
  if (!known(n) || !known(of) || of <= 0) return UNKNOWN;
  if (n <= 0) return "0%";
  const share = (100 * n) / of;
  if (share < 0.5) return "<1%";
  return `${Math.min(Math.max(Math.round(share), 1), n >= of ? 100 : 99)}%`;
}

const ID_SHOWN = 8;

/** What marks where a text was cut, as the language of the reader can draw it. */
export const dotsOf = (unicode: boolean) => (unicode ? "…" : "...");

/** One value as text, for a person or for a pipe. */
export function text(value: Value, mode: Mode, context: Context): string {
  switch (value.t) {
    case "text":
    case "name":
      return value.v;
    case "duration":
      return duration(value.ms, mode);
    case "size":
      return size(value.gb, mode, value.mark);
    case "money":
      return money(value.usd, mode, value.estimated);
    case "count":
      return thousands(value.n, mode);
    case "tokens":
      return known(value.n) ? `${Math.round(atLeastZero(value.n) / 1000)}k` : UNKNOWN;
    case "minutes":
      return known(value.n)
        ? `${wholeOrTenths(atLeastZero(value.n))}${mode === "person" ? " " : ""}min`
        : UNKNOWN;
    case "percent":
      return percent(value.n, value.of);
    case "command":
      return value.line.replaceAll(/\s+/g, " ").trim();
    case "folder":
      // A person knows their projects by name; an agent must tell two checkouts of one project apart.
      return mode === "person" ? context.project(value.path) : tilde(value.path, context.home);
    case "path":
      return tilde(value.path, context.home);
    case "id":
      return mode === "person" ? value.v.slice(0, ID_SHOWN) : value.v;
    case "session":
      return mode === "person" ? value.name || `pid ${value.pid}` : String(value.pid);
    case "state":
      if (value.is === "running") return "running";
      return mode === "person" ? `${value.is} ${value.place}` : `${value.is}#${value.place}`;
    case "places":
      return mode === "person" ? placesText(value.n) : value.n.join(",");
    case "none":
      return UNKNOWN;
    case "unknown":
      return NOT_READ;
  }
}

/** Places in the order given, runs of three or more in a row as a range: `2nd, 5th`, `2nd to 4th, 7th`. Never drops one. */
function placesText(places: readonly number[]): string {
  const parts: string[] = [];
  for (let at = 0; at < places.length; ) {
    let end = at;
    while (places[end + 1] === (places[end] ?? 0) + 1) end++;
    const first = ordinal(places[at] ?? 0);
    if (end - at >= 2) parts.push(`${first} to ${ordinal(places[end] ?? 0)}`);
    else for (let one = at; one <= end; one++) parts.push(ordinal(places[one] ?? 0));
    at = end + 1;
  }
  return parts.join(", ");
}

/** 1st, 2nd, 3rd, 4th, 11th, 21st. */
function ordinal(n: number): string {
  const last = n % 100 >= 11 && n % 100 <= 13 ? 0 : n % 10;
  return `${n}${["th", "st", "nd", "rd"][last] ?? "th"}`;
}

/** The words of a line of prose, as written. */
export const inline = (parts: Inline, mode: Mode, context: Context): string =>
  parts.map((part) => (typeof part === "string" ? part : text(part, mode, context))).join("");

/** A path under the home as people write it: ~/.local/bin/menisk. */
function tilde(path: string, home: string): string {
  if (home === "/" || home === "") return path;
  return path === home || path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
}

/** Every value of a block, in the order it is read. */
function valuesOf(block: Block): Value[] {
  const only = (parts: Inline) => parts.filter((part) => typeof part !== "string");
  switch (block.kind) {
    case "summary":
    case "note":
    case "warning":
      return only(block.text);
    case "section":
      return only(block.aside);
    case "legend":
    case "signs":
      return [];
    case "bar":
      return block.parts.flatMap(({ key }) =>
        key ? [key.reserved, ...(key.used ? [key.used] : []), ...(key.of ? [key.of] : [])] : [],
      );
    case "thread":
      return [
        block.title,
        ...[...block.done, ...block.now, ...block.next].flatMap((step) => only(step.facts)),
      ];
    case "table":
      return block.rows.flat();
    case "facts":
      return block.rows.flatMap((fact) => [
        ...(typeof fact.label === "string" ? [] : [fact.label]),
        ...only(fact.text),
        ...(fact.detail?.flatMap(only) ?? []),
      ]);
  }
}

/** What each sign means, and the values that are written with it. */
const SIGNS: readonly { means: string; shownBy: (value: Value) => boolean }[] = [
  {
    means: `${ESTIMATE} is the memory a waiting job is expected to need.`,
    shownBy: (value) => value.t === "size" && value.mark === "expected",
  },
  {
    means: "+ is at least that much: the system does not tell of all of it.",
    shownBy: (value) => value.t === "size" && value.mark === "minimum",
  },
  {
    means: `${ESTIMATE} before an amount: it is estimated from the price of another model.`,
    shownBy: (value) => value.t === "money" && value.estimated,
  },
  { means: "? is what the system does not tell.", shownBy: (value) => value.t === "unknown" },
];

/** What the signs that blocks hold mean, none that they do not hold. */
export function signsMeant(doc: Doc): string[] {
  const values = doc.flatMap(valuesOf);
  return SIGNS.filter(({ shownBy }) => values.some(shownBy)).map(({ means }) => means);
}

/** What the columns that blocks hold mean, each sentence once, in the order of the columns. */
export const columnsMeant = (doc: Doc): string[] => [
  ...new Set(
    doc.flatMap((block) =>
      block.kind === "table" ? block.columns.flatMap(({ means }) => means ?? []) : [],
    ),
  ),
];

/** The name of a folder is its last part, and its parent is added only where two folders share a name. */
export function projectNames(doc: Doc): (folder: string) => string {
  const folders = new Set(
    doc.flatMap(valuesOf).flatMap((value) => (value.t === "folder" ? [value.path] : [])),
  );
  const named = new Map<string, number>();
  for (const folder of folders) {
    const name = folder.split("/").pop() ?? folder;
    named.set(name, (named.get(name) ?? 0) + 1);
  }
  return (folder) => {
    const parts = folder.split("/");
    const name = parts.pop() ?? folder;
    return (named.get(name) ?? 0) > 1 && parts.length > 0 ? `${parts.pop()}/${name}` : name;
  };
}

/**
 * Control characters (C0, DEL, C1) and line and paragraph separators in text that came from outside (a session
 * named from a conversation, a command, a path) would redraw the screen, retitle the window, write to the
 * clipboard or break a row. A line break or a tab reads as a space, the others are dropped.
 */
const CONTROL = /\p{Cc}/gu;
const SPACING = /[\t\n\r\p{Zl}\p{Zp}]/gu;
const clean = (shown: string): string => shown.replaceAll(SPACING, " ").replaceAll(CONTROL, "");

const cleanValue = (value: Value): Value => {
  switch (value.t) {
    case "text":
    case "name":
    case "id":
      return { ...value, v: clean(value.v) };
    case "command":
      return { ...value, line: clean(value.line) };
    case "folder":
    case "path":
      return { ...value, path: clean(value.path) };
    case "session":
      return { ...value, name: value.name === undefined ? undefined : clean(value.name) };
    default:
      return value;
  }
};
export const cleanInline = (parts: Inline): Inline =>
  parts.map((part) => (typeof part === "string" ? clean(part) : cleanValue(part)));

function cleanBlock(block: Block): Block {
  switch (block.kind) {
    case "summary":
    case "note":
    case "warning":
      return { ...block, text: cleanInline(block.text) };
    case "legend":
    case "signs":
      return block;
    case "bar":
      return {
        ...block,
        parts: block.parts.map(({ key, ...part }) => ({
          ...part,
          ...(key ? { key: { ...key, name: cleanValue(key.name) } } : {}),
        })),
      };
    case "thread": {
      const steps = (list: readonly Step[]) =>
        list.map((step) => ({
          ...step,
          name: cleanValue(step.name),
          facts: cleanInline(step.facts),
        }));
      return {
        ...block,
        title: cleanValue(block.title),
        done: steps(block.done),
        now: steps(block.now),
        next: steps(block.next),
      };
    }
    case "section":
      return { ...block, title: clean(block.title), aside: cleanInline(block.aside) };
    case "table":
      return {
        ...block,
        columns: block.columns.map((column) => ({ ...column, head: clean(column.head) })),
        rows: block.rows.map((row) => row.map(cleanValue)),
      };
    case "facts":
      return {
        ...block,
        rows: block.rows.map((fact) => ({
          ...fact,
          label: typeof fact.label === "string" ? clean(fact.label) : cleanValue(fact.label),
          text: cleanInline(fact.text),
          ...(fact.detail ? { detail: fact.detail.map(cleanInline) } : {}),
        })),
      };
  }
}

/** The document as a renderer may write it: every string of it free of control characters. */
export const cleaned = (doc: Doc): Doc => doc.map(cleanBlock);
