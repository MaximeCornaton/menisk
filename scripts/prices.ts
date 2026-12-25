// Compares the prices of Menisk with the official pricing page: `bun scripts/prices.ts`, and with `--write`
// brings our table up to it. Not part of the program, which never asks the network for a price.
// Ends with 0 when they are equal, 1 when they differ (written or not), 2 when the page cannot be read.
import { join } from "node:path";
import { parseArgs } from "node:util";
import table from "../src/domain/prices.json";
import type { PriceTable } from "../src/domain/prices.ts";
import { SECOND } from "../src/domain/units.ts";
import { differences, readPricingPage, updated } from "./price-page.ts";
import { Refusal } from "./refusal.ts";

export const ENDS = { equal: 0, different: 1, unreadable: 2 } as const;

/** The file of our table, from the root of the repository. */
export const TABLE = "src/domain/prices.json";
const TABLE_FILE = join(import.meta.dir, "..", TABLE);
const PAGE_LIMIT = 30 * SECOND;

/** Where the text of the page comes from. */
export type PageSource = () => Promise<string>;

export interface Reading {
  table: PriceTable;
  page: PageSource;
  /** Given to write what differs. */
  write: ((table: PriceTable) => Promise<unknown>) | undefined;
  say: (line: string) => void;
}

/** One reading of the page. Whatever goes wrong is told and ends as unreadable: never taken for equal. */
export async function checkPrices({ table, page, write, say }: Reading): Promise<number> {
  try {
    const read = readPricingPage(await page());
    const found = differences(table, read);
    for (const line of found) say(line);
    if (found.length === 0) return ENDS.equal;
    await write?.(updated(table, read));
    return ENDS.different;
  } catch (error) {
    say(error instanceof Refusal ? error.message : `the prices could not be checked: ${error}`);
    return ENDS.unreadable;
  }
}

export const pageAt =
  (address: string): PageSource =>
  async () => {
    const answer = await fetch(address, { signal: AbortSignal.timeout(PAGE_LIMIT) });
    if (!answer.ok) throw new Refusal(`${address} answered ${answer.status}`);
    return answer.text();
  };

if (import.meta.main) {
  const { values } = parseArgs({ options: { write: { type: "boolean", default: false } } });
  process.exitCode = await checkPrices({
    table,
    page: pageAt(table.page),
    write: values.write
      ? (next) => Bun.write(TABLE_FILE, `${JSON.stringify(next, null, 2)}\n`)
      : undefined,
    say: console.log,
  });
}
