// The state of the script of a page (site/kit/script.ts), and the words the build writes by running it
// (site/kit/build/written.ts), on pages that are no site's.
import { afterAll, afterEach, beforeEach, describe, expect, jest, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { written } from "../site/build/written.ts";
import { controlsOf } from "../site/kit/build/controls.ts";
import { scriptOf } from "../site/kit/build/written.ts";
import { rulesOf } from "../site/kit/css.ts";
import {
  followed,
  LONGEST_HIDDEN,
  leave,
  ran,
  SCRIPT_STATE,
  type ScriptState,
} from "../site/kit/script.ts";

const KIT = join(import.meta.dir, "..", "site", "kit");
const base = await Bun.file(join(KIT, "base.css")).text();
const SHELL =
  '<html lang="en"><head><title>t</title><script type="module" src="./page.ts"></script></head>';

describe("the state of the script of a page", () => {
  const page = { document: globalThis.document, location: globalThis.location };
  let said = new Map<string, string>();
  const sentTo: string[] = [];
  /** What the tag of the script says of itself, as far as the page takes it back. */
  const told = new Set<string>();
  const script = { removeAttribute: (name: string) => void told.delete(name) };
  /** How often the section of the address was reached. */
  let reached = 0;
  const section = { scrollIntoView: () => void reached++ };
  const root = {
    getAttribute: (name: string) => said.get(name) ?? null,
    setAttribute: (name: string, value: string) => void said.set(name, value),
  };
  const state = () => said.get(SCRIPT_STATE);
  const html = followed(SHELL);
  /** Runs what the page holds between `before` and `after`, as a browser does. */
  function run(before: string, after: string) {
    const code = html.split(before)[1]?.split(after)[0];
    if (code === undefined) throw new Error(`the page holds no ${before}`);
    new Function(code)();
  }
  const first = () => run("<script>", "</script>");
  const settle = { loads: () => run('onload="', '"'), fails: () => run('onerror="', '"') };

  beforeEach(() => {
    jest.useFakeTimers();
    said = new Map();
    sentTo.length = 0;
    reached = 0;
    told.add("blocking");
    Object.assign(globalThis, {
      document: {
        documentElement: root,
        querySelector: () => script,
        getElementById: (id: string) => (id === "commands" ? section : null),
      },
      location: { hash: "#commands", replace: (address: string) => sentTo.push(address) },
    });
  });
  afterEach(() => {
    jest.useRealTimers();
    Object.assign(globalThis, page);
  });

  test("is said before anything of the page is read, by a script alone", () => {
    expect(state()).toBeUndefined();
    first();
    expect(state()).toBe("coming");
    expect(html.indexOf("<script>")).toBeLessThan(html.indexOf("<title"));
  });

  test("is that it ran, which nothing after takes back, the time neither", () => {
    first();
    ran();
    settle.loads();
    jest.advanceTimersByTime(LONGEST_HIDDEN);
    expect([state(), reached]).toEqual(["ran", 0]);
  });

  test.each(["loads", "fails"] as const)("is settled when it %s without a word", (how) => {
    first();
    settle[how]();
    expect(state()).toBe("settled");
  });

  // Stopped by the reader, or in a browser that runs no module: nothing says that the script will not come.
  test.each<[string, () => void]>([
    ["comes", () => {}],
    ["leaves", () => leave("../fr/")],
  ])("is settled in the end when it %s and nothing follows", (_, act) => {
    first();
    act();
    const hidden = state();
    jest.advanceTimersByTime(LONGEST_HIDDEN - 1);
    expect([state(), told.has("blocking"), reached]).toEqual([hidden, true, 0]);
    jest.advanceTimersByTime(1);
    expect([state(), told.has("blocking"), reached]).toEqual(["settled", false, 1]);
  });

  test("is that it ran, however late, and the page is not hidden again to leave it", () => {
    first();
    jest.advanceTimersByTime(LONGEST_HIDDEN);
    leave("../fr/");
    expect([state(), sentTo]).toEqual(["settled", ["../fr/"]]);
    ran();
    settle.loads();
    expect(state()).toBe("ran");
  });

  test("is never that it ran once it leaves", () => {
    first();
    leave("../fr/");
    expect(ran).toThrow("sends its reader away");
    expect(state()).toBe("leaving");
  });

  test("is that it leaves, until the other page is there", () => {
    first();
    leave("../fr/");
    settle.loads();
    expect([state(), sentTo]).toEqual(["leaving", ["../fr/"]]);
  });

  test("has a stylesheet that hides the page in two states and its controls in all but one", () => {
    const read = (states: ScriptState[], not = "") =>
      states.map((one) =>
        not ? `html:not([${SCRIPT_STATE}="${one}"])` : `html[${SCRIPT_STATE}="${one}"]`,
      );
    const rules = rulesOf(base).filter(({ selector }) => selector.includes(SCRIPT_STATE));
    expect(rules.map(({ selector }) => selector.split(/,\s*/))).toEqual([
      read(["coming", "leaving"]),
      read(["ran"], "not").flatMap((root) => [`${root} button`, `${root} .scripted`]),
    ]);
  });

  test("shows a control only once it ran", () => {
    const held = '<html><p class="x"><button>a</button></p><button>b</button></html>';
    const site = ".x button { display: flex; }";
    expect(controlsOf(held, `${base}${site}`)).toEqual({ held: 2, shown: 0 });
    expect(controlsOf(held, `${base}${site}`, "settled")).toEqual({ held: 2, shown: 0 });
    expect(controlsOf(held, `${base}${site}`, "ran")).toEqual({ held: 2, shown: 2 });
    expect(controlsOf(held, "button { display: none; }")).toEqual({ held: 2, shown: 2 });
    expect(controlsOf(held, ".x button { display: none !important; }").shown).toBe(1);
  });
});

describe("the words the build writes", () => {
  const folder = mkdtempSync(join(tmpdir(), "site-written-"));
  afterAll(() => rmSync(folder, { recursive: true, force: true }));
  const BOX =
    '<body><p id="box" data-written></p><i id="bare"></i><b aria-hidden="true"></b></body></html>';
  let drawn = 0;

  /** The page whose script is `code`, written. */
  async function drawnBy(code: string) {
    const name = `page-${drawn++}`;
    const html = SHELL.replace("./page.ts", `./${name}.ts`) + BOX;
    const shell = join(folder, `${name}.html`);
    await Bun.write(shell, html);
    await Bun.write(
      join(folder, `${name}.ts`),
      `import { ran } from ${JSON.stringify(join(KIT, "script.ts"))};
       const at = (name: string) => document.querySelector(name)!;
       ${code}`,
    );
    return written({ html, url: "https://example.org/x/", script: await scriptOf(shell) });
  }
  const DRAWS = 'at("#box").textContent = "said";';
  /** Draws a box of the page, `scripted` or not, with a button in it. */
  const offers = (classes: string) =>
    `const box = document.createElement("div");
     box.className = "${classes}";
     box.append(" ", document.createElement("button"));
     document.body.append(box);`;

  test("are the ones its own script draws, in the boxes marked for them", async () => {
    const page = await drawnBy(`${DRAWS} at("b").textContent = "a drawing"; ran();`);
    expect(page).toContain('<p id="box" data-written="">said</p><i id="bare"></i>');
  });

  test("leave out a box of controls that says it is one", async () => {
    expect(await drawnBy(`${DRAWS} ${offers("options scripted")} ran();`)).toContain(">said</p>");
  });

  test.each([
    [
      "a word in a box that is not marked",
      `${DRAWS} at("#bare").textContent = "lost"; ran();`,
      '"lost"',
    ],
    ["a word after everything", `${DRAWS} document.body.append("lost"); ran();`, '"lost"'],
    ["another title", `${DRAWS} document.title = "lost"; ran();`, '"lost"'],
    [
      "another language than its head",
      `${DRAWS} document.documentElement.lang = "fr"; ran();`,
      '"fr"',
    ],
    ["a script that never says it ran", DRAWS, "ran()"],
    [
      "a script that waits before it ran",
      `${DRAWS} await new Promise((next) => setTimeout(next)); ran();`,
      "async",
    ],
    ["a script that runs a turn later", `${DRAWS} Promise.resolve().then(ran);`, "ran()"],
    [
      "a box of controls that is not said to be one",
      `${DRAWS} ${offers("options")} ran();`,
      "options",
    ],
    [
      "a size read before the page is laid out",
      `at("#box").getBoundingClientRect(); ran();`,
      "getBoundingClientRect",
    ],
  ])("are refused for %s", async (_, code, reason) => {
    const refused = await drawnBy(code).then(
      () => "",
      (error: unknown) => String(error),
    );
    expect(refused).toContain("was not written");
    expect(refused).toContain(reason);
  });
});
