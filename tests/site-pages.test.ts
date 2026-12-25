import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { fakeBrowser } from "./fake-page.ts";
import { wish } from "./wish.ts";

// The pages of the site as they run, against a browser in memory: what each does when it opens, when the reader goes
// back or forward in it, and when they turn from one doc to the other.

const { FakeElement, page, elementOf, listeners, moving, moves, pushed } = fakeBrowser();

/** The version the build of the site writes into its code (site/build.ts). */
const VERSION = "MENISK_VERSION";
beforeAll(() => void Object.assign(globalThis, { [VERSION]: "0.0.0" }));
afterAll(() => void Reflect.deleteProperty(globalThis, VERSION));

/** Runs a page as the browser does, once: its path is not written out, a page is run and nothing is taken from it. */
async function open(name: string): Promise<(typeof listeners)[number][]> {
  const from = listeners.length;
  await import(join(import.meta.dir, "..", "site", name));
  return listeners.slice(from);
}
/** Tells every listener of a page for `type` that it happened. */
const tell = (of: typeof listeners, type: string, target: unknown = null) => {
  const event = { target, preventDefault: () => {}, button: 0 };
  for (const one of of) if (one.type === type) one.listener(event);
};
/** Goes back or forward to `path`, as the browser does: the address first, then it says so. */
const returnTo = (of: typeof listeners, path: string) => {
  page.address = new URL(path, page.address).href;
  tell(of, "popstate");
};
const spoken = () => page.document.documentElement.lang;

describe("the home page", () => {
  test("opens with a machine at work, and follows the language of the address it is brought back to", async () => {
    // The page opens calm: nothing of it moves on its own.
    wish.turn(true);
    const home = await open("main.ts");
    const memory = elementOf("memory");
    expect(memory.having("memory-bar")).toHaveLength(1);
    const [picker] = memory.having("choice");
    expect(picker?.children.map((one) => one.getAttribute("aria-pressed"))).toContain("true");

    // Another tab has chosen French since: an address that asks for none keeps the language on the screen.
    page.stored.set("menisk-language", "fr");
    returnTo(home, "#memory");
    expect(spoken()).toBe("en");
    returnTo(home, "/menisk/fr/#how");
    expect(spoken()).toBe("fr");
    returnTo(home, "/menisk/#how");
    expect(spoken()).toBe("fr");
    returnTo(home, "/menisk/en/");
    expect(spoken()).toBe("en");
  });
});

describe("the docs", () => {
  test("turn the way the reader goes, and follow the language of the address", async () => {
    page.address = "https://example.org/menisk/docs/";
    page.document.body.dataset.page = "usage";
    const docs = await open("docs.ts");
    const link = new FakeElement("a");
    link.dataset.doc = "architecture";
    tell(docs, "click", link);
    expect(pushed).toEqual(["../docs/architecture/"]);
    expect(moving.at(-1)).toMatchObject({ change: "doc", direction: "forward" });
    moves.at(-1)?.();
    await Promise.resolve();

    page.stored.set("menisk-language", "fr");
    returnTo(docs, "/menisk/docs/");
    expect(moving.at(-1)).toMatchObject({ change: "doc", direction: "back" });
    expect(spoken()).toBe("en");
    moves.at(-1)?.();
    await Promise.resolve();
    returnTo(docs, "/menisk/fr/docs/");
    expect(spoken()).toBe("fr");
  });
});
