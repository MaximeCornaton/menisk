/**
 * The one home of every unit and every number format. A value is written the same wherever it appears:
 * for a person (spaces, thousands separators) and for a pipe (compact, nothing to split on but the line).
 */
import type { Block, Doc, Inline, Kind, Value } from "./blocks.ts";

export type Mode = "person" | "pipe";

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
]);

const two = (n: number) => String(n).padStart(2, "0");

/** 4 s reads 4s, 252 s reads 4m 12s, 3 h 5 min reads 3h 05m. */
export function duration(ms: number, mode: Mode): string {
  const seconds = Math.round(ms / 1000);
  const gap = mode === "person" ? " " : "";
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m${gap}${two(seconds % 60)}s`;
  return `${Math.floor(minutes / 60)}h${gap}${two(minutes % 60)}m`;
}

/** 4 reads 4.0 GB, and ~4.0 GB when the job has not been measured yet. */
export const size = (gb: number, mode: Mode, expected = false) =>
  `${expected ? "~" : ""}${gb.toFixed(1)}${mode === "person" ? " " : ""}GB`;

const thousands = (n: number, mode: Mode) =>
  mode === "person" ? n.toLocaleString("en-US") : String(n);

/** Cents under $100, whole dollars above. */
export const money = (usd: number, mode: Mode) =>
  usd < 100 ? `$${usd.toFixed(2)}` : `$${thousands(Math.round(usd), mode)}`;

/** Never 0% for something, never 100% for almost all. */
export function percent(n: number, of: number): string {
  if (n === 0 || of <= 0) return "0%";
  const share = (100 * n) / of;
  if (share < 0.5) return "<1%";
  return `${Math.min(Math.max(Math.round(share), 1), n >= of ? 100 : 99)}%`;
}

const ID_SHOWN = 8;

/** One value as text, for a person or for a pipe. */
export function text(value: Value, mode: Mode, context: Context): string {
  switch (value.t) {
    case "text":
    case "name":
      return value.v;
    case "duration":
      return duration(value.ms, mode);
    case "size":
      return size(value.gb, mode, value.expected);
    case "money":
      return money(value.usd, mode);
    case "count":
      return thousands(value.n, mode);
    case "tokens":
      return `${Math.round(value.n / 1000)}k`;
    case "minutes":
      return `${value.n}${mode === "person" ? " " : ""}min`;
    case "percent":
      return percent(value.n, value.of);
    case "command":
      return value.line.replaceAll(/\s+/g, " ").trim();
    case "folder":
      return context.project(value.path);
    case "path":
      return tilde(value.path, context.home);
    case "id":
      return mode === "person" ? value.v.slice(0, ID_SHOWN) : value.v;
    case "session":
      return mode === "person" ? value.name || `pid ${value.pid}` : String(value.pid);
    case "state":
      if (value.is === "running") return "running";
      return mode === "person" ? `${value.is} ${value.place}` : `${value.is}#${value.place}`;
    case "none":
      return "-";
  }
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
    case "legend":
      return only(block.text);
    case "section":
      return only(block.aside);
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
