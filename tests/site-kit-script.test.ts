// The state of the script of a page (site/kit/script.ts), and the words the build writes by running it
// (site/kit/build/written.ts), on pages that are no site's.
import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { written } from "../site/build/written.ts";
import { controlsOf } from "../site/kit/build/controls.ts";
import { scriptOf } from "../site/kit/build/written.ts";
import { rulesOf } from "../site/kit/css.ts";
import { followed, leave, ran, SCRIPT_STATE, type ScriptState } from "../site/kit/script.ts";

const KIT = join(import.meta.dir, "..", "site", "kit");
const base = await Bun.file(join(KIT, "base.css")).text();
const SHELL =
  '<html lang="en"><head><title>t</title><script type="module" src="./page.ts"></script></head>';

describe("the state of the script of a page", () => {
  const page = { document: globalThis.document, location: globalThis.location };
  let said = new Map<string, string>();
  const sentTo: string[] = [];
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
    said = new Map();
    Object.assign(globalThis, {
      document: { documentElement: root },
      location: { replace: (address: string) => sentTo.push(address) },
    });
  });
  afterEach(() => void Object.assign(globalThis, page));

  test("is said before anything of the page is read, by a script alone", () => {
    expect(state()).toBeUndefined();
    first();
    expect(state()).toBe("coming");
    expect(html.indexOf("<script>")).toBeLessThan(html.indexOf("<title"));
  });

  test("is that it ran, which nothing after takes back", () => {
    first();
    ran();
    settle.loads();
    expect(state()).toBe("ran");
  });

  test.each(["loads", "fails"] as const)("is that it failed when it %s without a word", (how) => {
    first();
    settle[how]();
    expect(state()).toBe("failed");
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
    expect(controlsOf(held, `${base}${site}`, "failed")).toEqual({ held: 2, shown: 0 });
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

  test("are the ones its own script draws, in the boxes marked for them", async () => {
    const page = await drawnBy(`${DRAWS} at("b").textContent = "a drawing"; ran();`);
    expect(page).toContain('<p id="box" data-written="">said</p><i id="bare"></i>');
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
