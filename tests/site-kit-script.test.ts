// The state of the script of a page (site/kit/script.ts), and the words the build writes by running it
// (site/kit/build/written.ts), on pages that are no site's.
import { afterAll, afterEach, beforeEach, describe, expect, jest, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { written } from "../site/build/written.ts";
import { CONTROL, controlsOf, livelyOf } from "../site/kit/build/controls.ts";
import { scriptOf } from "../site/kit/build/written.ts";
import { rulesOf, selectorsOf } from "../site/kit/css.ts";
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
    // Its reader has been in the page since: the time does not take them back to the section of the address.
    jest.advanceTimersByTime(LONGEST_HIDDEN);
    expect([state(), reached]).toEqual(["settled", 0]);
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

  test.each<[ScriptState, () => void]>([
    ["leaving", () => leave("../fr/")],
    ["ran", ran],
  ])("is never that it ran after %s", (last, act) => {
    first();
    act();
    expect(ran).toThrow(`after "${last}"`);
    expect(state()).toBe(last);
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
    const rules = rulesOf(base).filter(
      ({ selector, declarations }) =>
        selector.includes(SCRIPT_STATE) &&
        declarations.some((one) => /^(visibility|display):/.test(one)),
    );
    expect(rules.map(({ selector }) => selector.split(/,\s*/))).toEqual([
      read(["coming", "leaving"]),
      read(["ran"], "not").flatMap((root) =>
        [...selectorsOf(CONTROL), ".scripted"].map((control) => `${root} ${control}`),
      ),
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
    // A rule that insists too, wherever it stands: it may be the stronger one.
    for (const insists of [
      ".x button { display: flex !important; }",
      "@media print { button { display: block!important; } }",
    ])
      expect(controlsOf(held, `${base}${insists}`).shown).toBeGreaterThan(0);
    const fields = "<html><input><select></select><textarea></textarea></html>";
    expect(controlsOf(fields, base)).toEqual({ held: 3, shown: 0 });
  });

  test("looks alive only where something answers", () => {
    const held =
      '<html><div class="command"><button>copy</button></div><a href="./"><b class="x">to</b></a></html>';
    expect(livelyOf(held, base)).toBe(0);
    expect(livelyOf(held, base, "settled")).toBe(0);
    expect(livelyOf(held, base, "ran")).toBe(1);
    const never = "<html><p class='x'>a</p><a>b</a></html>";
    expect(livelyOf(never, ".x { cursor: pointer; }")).toBe(1);
    expect(livelyOf(never, "@media (hover: hover) { .y, .x:hover { color: red; } }")).toBe(1);
    expect(livelyOf(never, "a:hover { color: red; }")).toBe(1);
    expect(livelyOf(never, ".x { cursor: default; }")).toBe(0);
  });

  test.each([
    [".x:hover::after", 1],
    [".x:hover:before", 1],
    [".x:not(.y):hover", 1],
    [".box > :hover", 3],
    [".box:hover .x", 1],
    [".x:hover ~ .y", 1],
    [".x:not(.y, .z):hover+.y", 1],
    // What a browser answers by itself may be lit from around it.
    [".box:hover a", 0],
    [".x:hover ~ a", 0],
    // The browser's own.
    ["::-webkit-scrollbar-thumb:hover", 0],
    [".box::-webkit-scrollbar-thumb:hover", 0],
  ])("looks alive where its look changes when the sheet says %s", (selector, lively) => {
    const page =
      "<html><div class='box'><p class='x'>a</p><p class='y'>b</p><p>c</p><a href='./'>d</a></div></html>";
    expect(livelyOf(page, `${selector} { color: red; }`)).toBe(lively);
  });

  test("looks alive when a part of it takes the shape of the pointer", () => {
    expect(livelyOf("<html><p class='x'>a</p></html>", ".x::before { cursor: pointer; }")).toBe(1);
  });

  test("is not hidden by a rule about a part of it", () => {
    const held = "<html><button>a</button></html>";
    expect(controlsOf(held, "button::before { display: none !important; }").shown).toBe(1);
    const part = "button::before { display: block !important; }";
    expect(controlsOf(held, `${base}${part}`).shown).toBe(0);
  });

  test("names the selector that the build cannot read", () => {
    const page = "<html><p>a</p></html>";
    expect(() => livelyOf(page, "p:has(b):hover { color: red; }")).toThrow('"p:has(b):hover"');
    const hides = "p + button { display: none !important; }";
    expect(() => controlsOf(page, hides)).toThrow('"p + button"');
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
  /** Draws `held` in a box of the page, `scripted` or not. */
  const offers = (classes: string, held = " <button></button>") =>
    `const box = document.createElement("div");
     box.className = "${classes}";
     box.innerHTML = ${JSON.stringify(held)};
     document.body.append(box);`;

  test("are the ones its own script draws, in the boxes marked for them", async () => {
    const page = await drawnBy(`${DRAWS} at("b").textContent = "a drawing"; ran();`);
    expect(page).toContain('<p id="box" data-written="">said</p><i id="bare"></i>');
  });

  test.each([
    ["a box of controls that says it is one", offers("options scripted")],
    ["what stands in such a box", offers("scripted", "<span><button></button></span>")],
    ["a control beside a drawing", offers("options", "<svg></svg><button></button>")],
  ])("leave out %s", async (_, code) => {
    expect(await drawnBy(`${DRAWS} ${code} ran();`)).toContain(">said</p>");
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
    ...[
      " <button></button>",
      "<!-- a note --><button></button>",
      '<span aria-hidden="true"></span><button></button>',
      "<input>",
      "<select><option>one</option></select>",
      "<textarea></textarea>",
    ].map((held): [string, string, string] => [
      `a box of controls that is not said to be one (${held})`,
      `${DRAWS} ${offers("options", held)} ran();`,
      "options",
    ]),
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
