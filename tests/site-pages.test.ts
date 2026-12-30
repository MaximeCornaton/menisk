import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import shown, { programShows } from "../site/build/shown.ts";
import { LONGEST_FRAME } from "../site/kit/dom.ts";
import { keep } from "../site/kit/kept.ts";
import { SCRIPT_STATE, type ScriptState } from "../site/kit/script.ts";
import { MORE } from "../site/shown.ts";
import { COLUMNS } from "../src/cli/lane-blocks.ts";
import { fakeBrowser } from "./fake-page.ts";
import { wish } from "./wish.ts";

// The pages of the site as they run, against a browser in memory: what each does when it opens, when the reader goes
// back or forward in it.

const browser = fakeBrowser();
const { FakeElement, brand, page, elementOf, listeners, left, reloaded } = browser;
const { clickOn, nextFrame, animated, comeOnScreen } = browser;

// The module of what the program shows, made here as the build and the server of the site make it.
Bun.plugin(shown);

/** The runs of a page so far: each has a name of its own, so that it is run again and not taken from the last one. */
let runs = 0;
/** Opens a page at `address` as the browser does, its script in `state`: its path is not written out, a page is run and
    nothing is taken from it. Returns what it listens to. */
async function open(
  name: string,
  address: string,
  state: ScriptState = "coming",
): Promise<(typeof listeners)[number][]> {
  page.address = new URL(address, page.address).href;
  page.document.documentElement.setAttribute(SCRIPT_STATE, state);
  const from = listeners.length;
  runs += 1;
  await import(`${join(import.meta.dir, "..", "site", name)}?run=${runs}`);
  return listeners.slice(from);
}
/** Goes back or forward to `path`, as the browser does: the address first, then it says so. */
const returnTo = (of: typeof listeners, path: string) => {
  page.address = new URL(path, page.address).href;
  for (const { type, listener } of of) if (type === "popstate") listener(clickOn());
};
const spoken = () => page.document.documentElement.lang;
/** The switch of language of the footer: which of its links is of the page shown, and a press on one by its place. */
const switches = () => elementOf("languages").children;
const pressed = () => switches().map((one) => one.getAttribute("aria-current"));
const press = (at: number) => switches()[at]?.click();
const ENGLISH = ["page", null];
const FRENCH = [null, "page"];
/** Gives the page one part of text, of this id, and returns the rail that leads to it. */
function laidOut(id: string | undefined) {
  const part = Object.assign(new FakeElement("section"), { id });
  const rail = elementOf("docs-rail");
  elementOf("docs-text").querySelectorAll = () => [part];
  rail.querySelectorAll = () => rail.children;
  return rail;
}

describe("the home page", () => {
  /** The places of the section of the queue, each made as it is asked for, and what each holds. */
  function placesOfHow() {
    const places = new Map<string, InstanceType<typeof FakeElement>>();
    const how = elementOf("how");
    how.querySelector = (place: string) => {
      const box = places.get(place) ?? new FakeElement("div");
      places.set(place, box);
      return box;
    };
    how.querySelectorAll = (selectors: string) =>
      selectors.split(", ").flatMap((selector) => {
        const [place = "", what = ""] = selector.split(" ");
        return places.get(place)?.having(what.replace(".", "")) ?? [];
      });
    return places;
  }

  // Its reader has the page as the build wrote it: what the script draws in its place does not come in again, and what
  // is new afterwards does. This is the first test to open the page, and must stay so: only the first rendering of a
  // visit has arrivals to hold back (`newRendering`, one for all this file).
  test("moves nothing it is drawn with when its script is late, then what starts in it", async () => {
    placesOfHow();
    await open("main.ts", "/menisk/", "settled");
    expect(animated.length).toBe(0);

    const memory = elementOf("memory");
    /** How many parts of the bar that the memory shows have moved. */
    const widened = () => animated.filter((one) => memory.contains(one)).length;
    const landed = () => animated.filter((one) => one.tag === "svg" || one.classes.has("chip"));
    comeOnScreen();
    const FRAMES = 600;
    const start = performance.now();
    for (let frame = 1; frame <= FRAMES; frame++) nextFrame(start + frame * LONGEST_FRAME);
    expect(widened()).toBeGreaterThan(0);
    expect(landed().length).toBeGreaterThan(0);

    // A press on the picker puts another machine at work before the reader: its first commands widen at once.
    const [bar] = memory.having("memory-bar");
    const [picker] = memory.having("choice");
    picker?.children.find((one) => one.getAttribute("aria-pressed") === "false")?.click();
    expect(memory.having("memory-bar")[0] === bar).toBe(false);
    expect(widened()).toBeGreaterThan(0);
  });

  test("opens with a machine at work, and follows the language of the address it is brought back to", async () => {
    // The page opens calm: nothing of it moves on its own.
    wish.turn(true);
    const home = await open("main.ts", "/menisk/");
    const memory = elementOf("memory");
    expect(memory.having("memory-bar")).toHaveLength(1);
    const [picker] = memory.having("choice");
    expect(picker?.children.map((one) => one.getAttribute("aria-pressed"))).toContain("true");

    // Another tab has chosen French since: an address that asks for none keeps the language on the screen.
    page.stored.set("language", "fr");
    returnTo(home, "#memory");
    expect(spoken()).toBe("en");
    returnTo(home, "/menisk/fr/#how");
    expect(spoken()).toBe("fr");
    returnTo(home, "/menisk/#how");
    expect(spoken()).toBe("fr");
    returnTo(home, "/menisk/en/");
    expect(spoken()).toBe("en");
  });

  test("shows what the program prints at an install and in its table of rows", async () => {
    wish.turn(true);
    const places = placesOfHow();
    await open("main.ts", "/menisk/");
    const { install } = programShows();
    for (const line of install) expect(elementOf("install").textContent).toContain(line);

    const [table] = places.get(".over")?.children[0]?.having("rows") ?? [];
    const [head, body] = table?.children ?? [];
    const rows = [...(head?.children ?? []), ...(body?.children ?? [])];
    expect(head?.children.map((row) => row.children.map((cell) => cell.textContent))).toEqual([
      COLUMNS.map(({ head }) => head),
    ]);
    const spared = COLUMNS.map(({ drop }) => drop !== undefined);
    for (const row of rows)
      expect(row.children.map((cell) => cell.classes.has("spare"))).toEqual(spared);
    const waiting = (body?.children ?? []).filter((row) => row.classes.has("waiting"));
    expect(waiting.length).toBeGreaterThan(0);
    expect(waiting.map((row) => row.children[0]?.textContent)).toEqual(
      waiting.map((_, at) => `waiting ${at + 1}`),
    );
    // The heading of the lane and the line a waiting agent reads are the program's own.
    const textOf = (place: string) => places.get(place)?.children.map((one) => one.textContent);
    expect(textOf(".over")?.join()).toContain("Large jobs");
    expect(textOf(".over")?.join()).toContain(`${waiting.length} waiting, `);
    expect(textOf(".agents")?.join()).toContain(
      `menisk: waiting, place 1 of ${waiting.length} in the large jobs, ${MORE}`,
    );
  });

  // What the sheet shows of a box that keeps its room is checked by eye: no layout is computed here.
  test("keeps in its queue and in its agents the room of their fullest", async () => {
    const places = placesOfHow();
    await open("main.ts", "/menisk/");
    comeOnScreen();
    const agents = () => places.get(".agents")?.children ?? [];
    const rowsOf = (box: InstanceType<typeof FakeElement> | undefined) =>
      box?.having("rows")[0]?.children[1]?.children.length;
    const roomsOf = () => agents().map((one) => one.having("room").map((room) => room.textContent));
    const atOpen = roomsOf();
    let fewest = agents().length;
    const start = performance.now();
    for (let frame = 1; frame <= 1500; frame++) {
      nextFrame(start + frame * LONGEST_FRAME);
      const [shown, room] = places.get(".over")?.children[0]?.having("kept")[0]?.children ?? [];
      expect(room?.classes.has("room")).toBe(true);
      expect(rowsOf(room)).toBe(agents().length);
      fewest = Math.min(fewest, rowsOf(shown) ?? 0);
    }
    // Some agent thought by itself meanwhile: the queue lost its row, not the room for it.
    expect(fewest).toBeLessThan(agents().length);
    const longest = `menisk: waiting, place ${agents().length} of ${agents().length} in the large jobs, ${MORE}`;
    const call = expect.stringContaining("menisk run -- npx tsc --noEmit");
    expect(atOpen).toEqual(agents().map(() => [call, longest]));
    expect(roomsOf()).toEqual(atOpen);
  });

  test("changes its language at a press on the footer, and its brand leads to the page as it is", async () => {
    wish.turn(true);
    await open("main.ts", "/menisk/?utm=1");
    expect(pressed()).toEqual(ENGLISH);
    // A press on the language shown writes it in the address, and the brand follows.
    press(0);
    expect(brand.href).toBe("https://example.org/menisk/en/?utm=1");
    press(1);
    expect([spoken(), ...pressed()]).toEqual(["fr", ...FRENCH]);
    expect(brand.href).toBe("https://example.org/menisk/fr/?utm=1");
    press(0);
    expect([spoken(), ...pressed()]).toEqual(["en", ...ENGLISH]);
  });

  test("opens with the language of its address pressed", async () => {
    wish.turn(true);
    await open("main.ts", "/menisk/fr/");
    expect([spoken(), ...pressed()]).toEqual(["fr", ...FRENCH]);
  });
});

describe("a page of text", () => {
  /** The legal page as the build wrote it: its language in `<html>`, before its script runs. */
  async function openLegal(lang: string, address: string) {
    page.document.documentElement.lang = lang;
    page.document.body.dataset.page = "legal";
    return open("reading.ts", address);
  }

  test("is asked again when it is come back to, or switched, in another language", async () => {
    const legal = await openLegal("en", "/menisk/en/legal/?utm=1");
    expect(brand.getAttribute("href")).toBe("/menisk/en/");
    expect(pressed()).toEqual(ENGLISH);
    returnTo(legal, "#privacy");
    expect(reloaded).toHaveLength(0);
    press(1);
    expect(reloaded).toHaveLength(1);
    returnTo(legal, "/menisk/fr/legal/?utm=1");
    expect(reloaded).toHaveLength(2);
    expect(left).toEqual([]);
  });

  test("marks in its contents the part being read, as soon as it is laid out", async () => {
    const rail = laidOut("privacy");
    // Its contents are in its HTML, as the build writes them.
    const link = new FakeElement("a");
    link.setAttribute("href", "#privacy");
    rail.append(link);
    await openLegal("en", "/menisk/legal/");
    nextFrame();
    expect(link.getAttribute("aria-current")).toBe("location");
  });

  test("sends a reader of another language to theirs, at the same part", async () => {
    page.stored.set("language", "fr");
    await openLegal("en", "/menisk/legal/?utm=1#privacy");
    expect(left).toEqual(["/menisk/fr/legal/?utm=1#privacy"]);
  });
});

describe("every page of the site", () => {
  test.each([
    ["the home page", "main.ts", "/menisk/", undefined],
    ["a doc", "reading.ts", "/menisk/docs/", "usage"],
    ["a page of text", "reading.ts", "/menisk/legal/", "legal"],
    ["the page of a missing address", "lost.ts", "/menisk/none", undefined],
  ])(
    "%s is in the light that was chosen, then in the one chosen in another tab",
    async (_what, name, address, doc) => {
      if (doc) page.document.body.dataset.page = doc;
      // As the build writes it: a page of text in another language than its reader's is left at once.
      page.document.documentElement.lang = "en";
      keep("light", "night");
      const opened = await open(name, address);
      const { dataset } = page.document.documentElement;
      expect(dataset.light).toBe("night");
      keep("light", "day");
      for (const { type, listener } of opened) if (type === "storage") listener({ key: "light" });
      expect(dataset.light).toBe("day");
    },
  );
});
