import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { differences, readPricingPage, updated } from "../scripts/price-page.ts";
import { checkPrices, ENDS, pageAt } from "../scripts/prices.ts";
import type { PriceTable } from "../src/domain/prices.ts";

/** The two tables of the official page, as it was on the day this excerpt was saved. */
const PAGE = await Bun.file(join(import.meta.dir, "pricing-page.md")).text();
/** A table that says what the excerpt says: what a price costs today changes no test. */
const TABLE: PriceTable = { page: "", ...readPricingPage(PAGE) };

/** The excerpt with one thing changed. A change that finds nothing to change fails the test. */
function page(from: string | RegExp, to: string): string {
  const changed = PAGE.replace(from, to);
  expect(changed).not.toBe(PAGE);
  return changed;
}

/** What one reading of a page says, how it ends, and what it writes. */
async function check(text: string, { table = TABLE, write = true } = {}) {
  const said: string[] = [];
  let written: PriceTable | undefined;
  const ends = await checkPrices({
    table,
    page: async () => text,
    write: write
      ? async (next) => {
          written = next;
        }
      : undefined,
    say: (line) => said.push(line),
  });
  return { ends, said, written };
}

describe("the pricing page", () => {
  test("is read row by row: the figures, the factors, the two prices of a model", () => {
    expect(TABLE.factors).toEqual({ cacheWrite5m: 1.25, cacheWrite1h: 2, fast: 2 });
    expect(TABLE.models["claude-fable-5-2"]).toEqual({ input: 8, output: 40, cacheRead: 0.2 });
    expect(TABLE.models["claude-haiku-5-5"]).toEqual({
      input: 0.1,
      output: 0.5,
      cacheRead: 0.01,
      longPrompt: { over: 100_000, input: 0.5, output: 2.5, cacheRead: 0.05 },
    });
    expect(Object.keys(TABLE.models)).toContain("claude-mythos-5");
    expect(Object.keys(TABLE.models)).toContain("claude-opus-4");
  });

  test("that says what the table says is equal, and nothing is written", async () => {
    expect(await check(PAGE)).toEqual({ ends: ENDS.equal, said: [], written: undefined });
  });

  test("with another price is different, says it, and is written", async () => {
    const changed = page(/(\| Claude Opus 5 \|.*)\$0\.50 \/ MTok/, "$1$$0.60 / MTok");
    const { ends, said, written } = await check(changed);
    expect(ends).toBe(ENDS.different);
    expect(said).toEqual(["claude-opus-5 cacheRead: 0.5 here, 0.6 on the page"]);
    expect(written?.models["claude-opus-5"]?.cacheRead).toBe(0.6);
  });

  test("is only compared when nothing is to be written", async () => {
    const changed = page("$0.20 / MTok<sup>1</sup> | $40", "$0.40 / MTok<sup>1</sup> | $40");
    const { ends, said } = await check(changed, { write: false });
    expect(ends).toBe(ENDS.different);
    expect(said).toEqual(["claude-fable-5-2 cacheRead: 0.2 here, 0.4 on the page"]);
  });

  test("with a model we do not hold adds it", async () => {
    const changed = page(
      "| Claude Opus 4.5 |",
      "| Claude Opus 7 | $6 / MTok | $7.50 / MTok | $12 / MTok | $0.60 / MTok | $30 / MTok |\n| Claude Opus 4.5 |",
    );
    const { ends, said, written } = await check(changed);
    expect(ends).toBe(ENDS.different);
    expect(said).toEqual(["claude-opus-7: new, $6 input and $30 output"]);
    expect(written?.models["claude-opus-7"]).toEqual({ input: 6, output: 30, cacheRead: 0.6 });
  });

  test("that no longer lists a model leaves us its price", () => {
    const fewer = readPricingPage(page(/\| Claude Opus 4\.5 \|.*\n/, ""));
    expect(differences(TABLE, fewer)).toEqual([]);
    expect(updated(TABLE, fewer).models["claude-opus-4-5"]).toBeDefined();
  });

  test("whose factor changed for every model says it", async () => {
    const table = { ...TABLE, factors: { ...TABLE.factors, cacheWrite1h: 3 } };
    const { said, written } = await check(PAGE, { table });
    expect(said).toEqual(["factor cacheWrite1h: 3 here, 2 on the page"]);
    expect(written?.factors.cacheWrite1h).toBe(2);
  });

  test.each([
    [
      "a column moved",
      page("| Base input tokens | 5m cache writes |", "| 5m cache writes | Base input tokens |"),
      "the columns under",
    ],
    ["no table", "# Pricing\n\n## Model pricing\n\nSee the website.\n", "no table under"],
    ["no section", "<html></html>", 'no "## Model pricing"'],
    ["no fast prices", PAGE.slice(0, PAGE.indexOf("### Fast")), "### Fast mode pricing"],
    ["a price in other words", page("$40 / MTok |", "Contact us |"), "a price written"],
    ["a name of another form", page("| Claude Fable 5 |", "| Claude Next |"), "a model named"],
    [
      "a note that could change a price",
      page("| Claude Fable 5 |", "| Claude Fable 5 (batch) |"),
      "a model noted",
    ],
    [
      "an availability that says more",
      page("Mythos 5 ([limited availability]", "Mythos 5 ([limited availability, batch]"),
      "a model noted",
    ],
    [
      "a row cut off from its table",
      page("| Claude Opus 4.5 |", "\n| Claude Opus 4.5 |"),
      'more rows after the table under "## Model pricing"',
    ],
    [
      "a second table",
      page("## Feature-specific", "| Model | Batch |\n| --- | --- |\n\n## Feature-specific"),
      'more rows after the table under "## Model pricing"',
    ],
    [
      "a table under a sub-heading",
      page(
        "## Feature-specific",
        "### Batch\n\n| Model | Batch |\n| --- | --- |\n\n## Feature-specific",
      ),
      'more rows after the table under "## Model pricing"',
    ],
    [
      "a fast row cut off from its table",
      `${PAGE}\n| Claude Opus 4.8 | $10 USD / MTok | $50 USD / MTok |\n`,
      'more rows after the table under "### Fast mode pricing"',
    ],
    [
      "one side of a prompt length",
      page(/\| Claude Haiku 5\.5 \(for prompts over.*\n/, ""),
      "do not make one price",
    ],
    [
      "a write that is not one share of the input",
      page("$12.50 / MTok | $20", "$13 / MTok | $20"),
      "5 minute cache write is not one share",
    ],
    [
      "a fast price that is not one multiple",
      page("$16 USD / MTok", "$24 USD / MTok"),
      "the fast price is not one share",
    ],
  ])("with %s is not read, and never taken for equal", async (_, text, why) => {
    const { ends, said, written } = await check(text);
    expect(ends).toBe(ENDS.unreadable);
    expect(said.join("\n")).toContain(why);
    expect(written).toBeUndefined();
  });

  test("answered with an error is not read, whatever it holds", async () => {
    const server = Bun.serve({ port: 0, fetch: () => new Response(PAGE, { status: 503 }) });
    try {
      await expect(pageAt(server.url.href)()).rejects.toThrow("answered 503");
    } finally {
      server.stop(true);
    }
  });

  test("that does not answer is not equal either", async () => {
    const ends = await checkPrices({
      table: TABLE,
      page: () => Promise.reject(new Error("no network")),
      write: undefined,
      say: () => {},
    });
    expect(ends).toBe(ENDS.unreadable);
  });
});
