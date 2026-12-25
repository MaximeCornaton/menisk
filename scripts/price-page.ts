// The pricing page read into the shape of our table, and what differs between the two. Pure: no file, no
// network. Run by scripts/prices.ts. A page that no longer has the shape read here is refused, never half read.
import type { Price, PriceTable, Rate } from "../src/domain/prices.ts";
import { Refusal } from "./refusal.ts";

/** What the page says, of what our table holds. */
export type PagePrices = Pick<PriceTable, "factors" | "models">;

const MODELS_HEADING = "## Model pricing";
const MODELS_COLUMNS = [
  "Model",
  "Base input tokens",
  "5m cache writes",
  "1h cache writes",
  "Cache hits and refreshes",
  "Output tokens",
];
const FAST_HEADING = "### Fast mode pricing";
const FAST_COLUMNS = ["Model", "Input", "Output"];

const HEADING_MARKS = /^#*/;
const LINK = /\[([^\]]*)\]\([^)]*\)/g;
const NAME = /^Claude ([A-Z][a-z]+) (\d+(?:\.\d+)?)(?: \((.+)\))?$/;
/** What a name may say between brackets that changes nothing of its price. */
const AVAILABILITY = /^(limited availability|retired, except on .+)$/;
const PROMPT_TIER = /^for prompts (up to|over) ([\d,]+) tokens$/;
const MODEL_PRICE = /^\$(\d+(?:\.\d+)?) \/ MTok(?:<sup>\d+<\/sup>)?$/;
const FAST_PRICE = /^\$(\d+(?:\.\d+)?) USD \/ MTok$/;
/** The decimals a factor is told with: a division of two prices is not exact. */
const FACTOR_PRECISION = 1e6;

function refuse(why: string): never {
  throw new Refusal(`the pricing page no longer has the shape that is read here: ${why}`);
}

const cellsOf = (line: string) =>
  line
    .split("|")
    .slice(1, -1)
    .map((cell) => cell.trim());

/** How deep a heading is, none for a line that is no heading. */
const levelOf = (line: string) => HEADING_MARKS.exec(line)?.[0].length ?? 0;

/** The rows of the one table of a heading's section, whose columns must be the ones expected, in their order. */
function tableUnder(lines: readonly string[], heading: string, columns: readonly string[]) {
  const at = lines.indexOf(heading);
  if (at < 0) refuse(`no "${heading}"`);
  const rest = lines.slice(at + 1);
  // The sub-headings are part of the section: a table under one of them is refused, not passed over.
  const next = rest.findIndex((line) => levelOf(line) > 0 && levelOf(line) <= levelOf(heading));
  const section = next < 0 ? rest : rest.slice(0, next);
  const first = section.findIndex((line) => line.startsWith("|"));
  if (first < 0) refuse(`no table under "${heading}"`);
  const after = section.slice(first);
  const end = after.findIndex((line) => !line.startsWith("|"));
  const [head = "", , ...rows] = end < 0 ? after : after.slice(0, end);
  // Rows cut off from their table, or a second table, would be read by nobody.
  if (end >= 0 && after.slice(end).some((line) => line.startsWith("|")))
    refuse(`more rows after the table under "${heading}"`);
  const found = cellsOf(head).join(" | ");
  if (found !== columns.join(" | ")) refuse(`the columns under "${heading}" are "${found}"`);
  if (rows.length === 0) refuse(`an empty table under "${heading}"`);
  return rows.map((row) => {
    const cells = cellsOf(row);
    return cells.length === columns.length ? cells : refuse(`a row of another length: ${row}`);
  });
}

/** The id of a model, as transcripts write it, and what its name says between brackets. */
function modelOf(cell: string): { id: string; note: string | undefined } {
  const [, family = "", version = "", note] =
    NAME.exec(cell.replace(LINK, "$1")) ?? refuse(`a model named "${cell}"`);
  return { id: `claude-${family.toLowerCase()}-${version.replace(".", "-")}`, note };
}

const dollars = (cell: string, form: RegExp) =>
  Number(form.exec(cell)?.[1] ?? refuse(`a price written "${cell}"`));

/** The one factor that every pair of prices holds: our table has no room for two. */
function factorOf(what: string, pairs: readonly (readonly [number, number])[]): number {
  const factors = new Set(
    pairs.map(([price, of]) => Math.round((price / of) * FACTOR_PRECISION) / FACTOR_PRECISION),
  );
  const [factor, ...others] = factors;
  return factor !== undefined && others.length === 0
    ? factor
    : refuse(`${what} is not one share of the price for every model (${[...factors].join(", ")})`);
}

/** One row of the table of models. */
function rowOf(cells: readonly string[]) {
  const [name = "", input = "", write5m = "", write1h = "", read = "", output = ""] = cells;
  const { id, note } = modelOf(name);
  const [, side, length = ""] = PROMPT_TIER.exec(note ?? "") ?? [];
  if (note !== undefined && side === undefined && !AVAILABILITY.test(note))
    refuse(`a model noted "${note}"`);
  const price = (cell: string) => dollars(cell, MODEL_PRICE);
  return {
    id,
    price: { input: price(input), output: price(output), cacheRead: price(read) } satisfies Price,
    write5m: price(write5m),
    write1h: price(write1h),
    /** For a model priced by prompt length, which side of which length this row is. */
    tier:
      side === undefined
        ? undefined
        : { long: side === "over", over: Number(length.replaceAll(",", "")) },
  };
}

/** The price of a model from its one row, or from its two rows, a short prompt and a long one. */
function rateOf(id: string, rows: readonly ReturnType<typeof rowOf>[]): Rate {
  const [first, ...others] = rows;
  if (first && others.length === 0 && !first.tier) return first.price;
  const short = rows.find((row) => row.tier?.long === false);
  const long = rows.find((row) => row.tier?.long === true);
  return rows.length === 2 && short && long?.tier && short.tier?.over === long.tier.over
    ? { ...short.price, longPrompt: { over: long.tier.over, ...long.price } }
    : refuse(`the rows of ${id} do not make one price`);
}

export function readPricingPage(markdown: string): PagePrices {
  const lines = markdown.split("\n").map((line) => line.trim());
  const rows = tableUnder(lines, MODELS_HEADING, MODELS_COLUMNS).map(rowOf);
  const models = Object.fromEntries(
    [...Map.groupBy(rows, (row) => row.id)].map(([id, own]) => [id, rateOf(id, own)]),
  );
  const fast = tableUnder(lines, FAST_HEADING, FAST_COLUMNS).flatMap(
    ([name = "", input = "", output = ""]) => {
      const { id } = modelOf(name);
      const base = models[id] ?? refuse(`a fast price for ${id}, which has no price`);
      return [
        [dollars(input, FAST_PRICE), base.input],
        [dollars(output, FAST_PRICE), base.output],
      ] as const;
    },
  );
  const writes = (of: "write5m" | "write1h") =>
    rows.map((row): [number, number] => [row[of], row.price.input]);
  return {
    factors: {
      cacheWrite5m: factorOf("a 5 minute cache write", writes("write5m")),
      cacheWrite1h: factorOf("a 1 hour cache write", writes("write1h")),
      fast: factorOf("the fast price", fast),
    },
    models,
  };
}

/** Every figure of a price or of the factors by its name, the ones of a long prompt included. */
const figures = (of: Rate | PriceTable["factors"]) =>
  new Map(
    Object.entries(of).flatMap(([name, value]): [string, number][] =>
      typeof value === "number"
        ? [[name, value]]
        : Object.entries<number>(value).map(([inner, figure]) => [`${name}.${inner}`, figure]),
    ),
  );

function changes(what: string, here: Map<string, number>, there: Map<string, number>): string[] {
  return [...new Set([...here.keys(), ...there.keys()])]
    .filter((name) => here.get(name) !== there.get(name))
    .map((name) => {
      const [was, is] = [here.get(name) ?? "none", there.get(name) ?? "none"];
      return `${what} ${name}: ${was} here, ${is} on the page`;
    });
}

/**
 * One line for each difference. A model that we hold and the page no longer lists is none: the calls it made
 * are still in the transcripts, so its price stays.
 */
export function differences(table: PagePrices, page: PagePrices): string[] {
  return [
    ...changes("factor", figures(table.factors), figures(page.factors)),
    ...Object.entries(page.models).flatMap(([id, rate]) => {
      const here = table.models[id];
      return here
        ? changes(id, figures(here), figures(rate))
        : [`${id}: new, $${rate.input} input and $${rate.output} output`];
    }),
  ];
}

/** Our table with what the page says. */
export const updated = (table: PriceTable, page: PagePrices): PriceTable => ({
  ...table,
  factors: page.factors,
  models: { ...table.models, ...page.models },
});
