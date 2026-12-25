import { contextOf, type Tokens } from "./call.ts";
import table from "./prices.json";

/** Dollars per million tokens. */
export interface Price {
  input: number;
  output: number;
  cacheRead: number;
}

/** The price of a model, and the one it takes once a whole prompt passes `over` tokens, when it has one. */
export interface Rate extends Price {
  longPrompt?: Price & { over: number };
}

/** The prices of the official page: what `prices.json` holds, written by `scripts/prices.ts`. */
export interface PriceTable {
  page: string;
  /** The day of the reading these prices were written from. */
  readOn: string;
  /** What multiplies a price, the same for every model: a cache write of the input price, fast mode of all. */
  factors: { cacheWrite5m: number; cacheWrite1h: number; fast: number };
  models: Record<string, Rate>;
}

/** Dollars at API prices, per kind of token. */
export interface Cost {
  input: number;
  cacheRead: number;
  cacheWrite: number;
  output: number;
}

export const NO_COST: Cost = { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 };

export function totalCost(cost: Cost): number {
  return cost.input + cost.cacheRead + cost.cacheWrite + cost.output;
}

export function addCost(a: Cost, b: Cost): Cost {
  return {
    input: a.input + b.input,
    cacheRead: a.cacheRead + b.cacheRead,
    cacheWrite: a.cacheWrite + b.cacheWrite,
    output: a.output + b.output,
  };
}

/**
 * What a call costs at API prices, one unit to compare models. `known`: the table holds its model.
 * `estimated`: it does not, and the call takes the price of `as`, the newest of its family. `unknown`: no
 * model of its family is known, so it has no cost, rather than a free one.
 */
export type Priced =
  { is: "known"; cost: Cost } | { is: "estimated"; cost: Cost; as: string } | { is: "unknown" };

const DATE_OF_ID = /-\d{8}$/;
const VERSIONED_ID = /^claude-([a-z]+)-(\d+)(?:-(\d+))?$/;

function versionOf(id: string) {
  const [, family, major, minor = "0"] = VERSIONED_ID.exec(id) ?? [];
  return family === undefined ? undefined : { family, major: Number(major), minor: Number(minor) };
}

/** The newest model of a table that is of the family of `id`, with its rate. */
function newestOfFamily(models: PriceTable["models"], id: string): [string, Rate] | undefined {
  const family = versionOf(id)?.family;
  return Object.entries(models)
    .flatMap(([known, rate]) => {
      const version = versionOf(known);
      return version && version.family === family ? [{ known, rate, ...version }] : [];
    })
    .sort((a, b) => b.major - a.major || b.minor - a.minor)
    .map(({ known, rate }): [string, Rate] => [known, rate])[0];
}

/** The rule of what a call costs, on the prices of one table. */
export function pricing({ factors, models }: PriceTable) {
  function cost(rate: Rate, { fast, tokens }: { fast: boolean; tokens: Tokens }): Cost {
    const long = rate.longPrompt;
    const price = long && contextOf(tokens) > long.over ? long : rate;
    const speed = (fast ? factors.fast : 1) / 1e6;
    const input = price.input * speed;
    return {
      input: tokens.input * input,
      cacheRead: tokens.cacheRead * price.cacheRead * speed,
      cacheWrite:
        (tokens.cacheWrite5m * factors.cacheWrite5m + tokens.cacheWrite1h * factors.cacheWrite1h) *
        input,
      output: tokens.output * price.output * speed,
    };
  }

  return (call: { model: string; fast: boolean; tokens: Tokens }): Priced => {
    const id = call.model.replace(DATE_OF_ID, "");
    const own = Object.hasOwn(models, id) ? models[id] : undefined;
    if (own) return { is: "known", cost: cost(own, call) };
    const [as, rate] = newestOfFamily(models, id) ?? [];
    return as !== undefined && rate
      ? { is: "estimated", cost: cost(rate, call), as }
      : { is: "unknown" };
  };
}

export const priceOf = pricing(table);
