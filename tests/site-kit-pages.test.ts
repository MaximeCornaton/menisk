import { beforeEach, describe, expect, jest, test } from "bun:test";
import { join } from "node:path";
import { textsOf } from "../site/kit/build/elements.ts";
import { showCommand } from "../site/kit/command.ts";
import { markContents } from "../site/kit/contents.ts";
import { rootOf, rulesOf, stuckHovers } from "../site/kit/css.ts";
import { make, moveTo, offer } from "../site/kit/dom.ts";
import { FONT_LICENCES, licenceFiles } from "../site/kit/fonts.ts";
import { followLight, offerLanguages, offerLights } from "../site/kit/footer.ts";
import { heads, paperOf } from "../site/kit/head.ts";
import { showHeader } from "../site/kit/header.ts";
import { heroSequence, wordByWord } from "../site/kit/hero.ts";
import { keep } from "../site/kit/kept.ts";
import { languagesOf } from "../site/kit/language.ts";
import { choose, type Light, lightNow, shine } from "../site/kit/light.ts";
import { DOC_IDS, HOME_IDS, PAGE_IDS, requireHtml } from "../site/kit/names.ts";
import { pagesOf } from "../site/kit/pages.ts";
import { SCRIPT_STATE, type ScriptState } from "../site/kit/script.ts";
import { change } from "../site/kit/transition.ts";
import { typedWindow } from "../site/kit/typed.ts";
import { first, LANGUAGE } from "../site/language.ts";
import { SITE_PAGES } from "../site/pages.ts";
import { parseJson } from "../src/domain/json.ts";
import { fakeBrowser } from "./fake-page.ts";
import { AUTHOR, SOFTWARE, THEME } from "./kit-site.ts";
import { wish } from "./wish.ts";

// What the kit does for a site, through its public functions, with a page and a store that stand for the browser's.

const browser = fakeBrowser();
const { FakeElement, page, icon, brand, elementOf, replaced, iconAtChange } = browser;
const { moving, moves, copied, scrolled, clickOn } = browser;

/** What became of the script of the page. */
const scriptIs = (state: ScriptState) => document.documentElement.setAttribute(SCRIPT_STATE, state);
beforeEach(() => scriptIs("ran"));

const childTextsOf = (element: Element) =>
  Array.from(element.children, (one) => one.textContent ?? "");

describe("what the reader chose", () => {
  // The author's own page (maximecornaton.github.io, choices.js), which has no kit, says these names and values too: a
  // change here is one there, else a choice is no longer the same on all their sites.
  test("is kept under the names all the sites of the origin share", () => {
    choose("night");
    LANGUAGE.settle("fr");
    expect([...page.stored]).toEqual([
      ["light", "night"],
      ["language", "fr"],
    ]);
  });

  test("the light is written on the page and read back, the system's until one is chosen", () => {
    expect(lightNow()).toBe("system");
    shine("night");
    expect(document.documentElement.dataset.light).toBe("night");
    expect(lightNow()).toBe("system");
    choose("day");
    expect(document.documentElement.dataset.light).toBe("day");
    expect(lightNow()).toBe("day");
    // What another site of the origin may have kept, and this one does not know.
    keep("light", "dusk");
    expect(lightNow()).toBe("system");
  });

  test("the light follows a choice made in another tab, on the page and in its switch", () => {
    offerLights(lightNames);
    const from = browser.listeners.length;
    followLight();
    /** Another tab changed what is kept under `key`. */
    const chosenElsewhere = (key: string | null) => {
      for (const { type, listener } of browser.listeners.slice(from))
        if (type === "storage") listener({ key });
    };
    const seen = () => [
      document.documentElement.dataset.light,
      elementOf("lights")
        .children.map((one) => one.getAttribute("aria-pressed"))
        .indexOf("true"),
    ];
    expect(seen()).toEqual(["system", 0]);
    keep("light", "night");
    chosenElsewhere("language");
    expect(seen()).toEqual(["system", 0]);
    chosenElsewhere("light");
    expect(seen()).toEqual(["night", 2]);
    // All that was kept is taken back: the browser names nothing.
    page.stored.clear();
    chosenElsewhere(null);
    expect(seen()).toEqual(["system", 0]);
  });

  const press = (id: string, at: number) => elementOf(id).children[at]?.click();
  const lightNames: Record<Light, string> = { system: "s", day: "d", night: "n" };

  const languageNames = { en: "English", fr: "Français" };

  test("a press on the language shown is kept too, and draws and moves nothing", () => {
    const drawn: string[] = [];
    offerLanguages(LANGUAGE, languageNames, "en", (code) => drawn.push(code));
    const shown = () =>
      elementOf("languages").children.map((one) => one.getAttribute("aria-current"));
    expect(shown()).toEqual(["page", null]);
    press("languages", 0);
    expect([...page.stored]).toEqual([["language", "en"]]);
    expect([drawn, moving]).toEqual([[], []]);
    press("languages", 1);
    expect(drawn).toEqual(["fr"]);
  });

  // What a script that failed drew leads there all the same, as what the build wrote does.
  test("a click on a language is the browser's to follow unless the script of the page ran", () => {
    page.address = "https://example.org/menisk/docs/";
    const drawn: string[] = [];
    offerLanguages(LANGUAGE, languageNames, "en", (code) => drawn.push(code));
    const [, french] = elementOf("languages").children;
    expect(["href", "lang"].map((name) => french?.getAttribute(name))).toEqual([
      "/menisk/fr/docs/",
      "fr",
    ]);
    for (const state of ["settled", "coming"] as const) {
      scriptIs(state);
      expect(french?.click()).toBe(false);
    }
    scriptIs("ran");
    expect(french?.click({ metaKey: true })).toBe(false);
    expect([drawn, replaced, [...page.stored]]).toEqual([[], [], []]);
    expect(french?.click()).toBe(true);
    expect([drawn, replaced]).toEqual([["fr"], ["/menisk/fr/docs/"]]);
  });

  // Decided: redrawing would start the page's demo again for a press that changes nothing on it.
  test("at a plain address it moves to the folder of the language, and no link is drawn again", () => {
    page.address = "https://example.org/menisk/docs/";
    const drawn: string[] = [];
    offerLanguages(LANGUAGE, languageNames, "fr", (code) => drawn.push(code));
    const before = LANGUAGE.linkTo("legal");
    press("languages", 1);
    expect([replaced, drawn]).toEqual([["/menisk/fr/docs/"], []]);
    // The link drawn before the press leads to the same page, where the kept choice speaks; one drawn now says it.
    expect([before, LANGUAGE.linkTo("legal")]).toEqual(["/menisk/legal/", "/menisk/fr/legal/"]);
    expect(page.stored.get("language")).toBe("fr");
  });

  test("a first visit keeps nothing, and a press keeps what was pressed", () => {
    followLight();
    offerLights(lightNames);
    offerLanguages(LANGUAGE, languageNames, first(), () => {});
    expect([...page.stored]).toEqual([]);
    press("lights", 1);
    expect([...page.stored]).toEqual([["light", "day"]]);
    press("languages", 1);
    expect(page.stored.get("language")).toBe("fr");
  });

  test("a page opens in the language of its address, then the one kept, then the browser's", () => {
    const other = languagesOf(
      pagesOf<"home", "en" | "de">({
        defaultLanguage: "en",
        pages: { home: { folder: "", languages: ["en", "de"] } },
      }),
    );
    expect(other.first()).toBe("de");
    keep("language", "en");
    expect(other.first()).toBe("en");
    page.address = "https://example.org/menisk/de/";
    expect(other.first()).toBe("de");
    page.address = "https://example.org/menisk/";
    expect(first()).toBe("en");
    page.address = "https://example.org/menisk/fr/";
    expect(first()).toBe("fr");
  });

  test("a change of language keeps the query and the hash, and the way to the icon", () => {
    page.address = "https://example.org/menisk/?from=a#install";
    LANGUAGE.settle("fr");
    expect(replaced).toEqual(["/menisk/fr/?from=a#install"]);
    expect(icon.getAttribute("href")).toBe("https://example.org/menisk/favicon.svg");
    LANGUAGE.settle("fr");
    expect(replaced).toHaveLength(1);
    expect(SITE_PAGES.addressIn("/menisk/fr/", "en")).toBe("/menisk/en/");
  });
});

describe("a change of address inside a page", () => {
  test("keeps the query, says its hash, and makes the way to the icon whole first", () => {
    page.address = "https://example.org/menisk/docs/?from=a#usage";
    moveTo("../docs/architecture/", "#how");
    expect(replaced).toEqual(["../docs/architecture/?from=a#how"]);
    expect(iconAtChange).toEqual(["https://example.org/menisk/docs/favicon.svg"]);
  });

  test("the header takes #hero off the address and keeps the query, for the brand too", () => {
    page.address = "https://example.org/menisk/?from=a#hero";
    showHeader({}, "Sections");
    expect(replaced).toEqual(["/menisk/?from=a"]);
    // The brand leads to the page as it is now, without its hash, whatever its address has become.
    expect(brand.href).toBe("https://example.org/menisk/?from=a");
    page.address = "https://example.org/menisk/fr/?from=a#how";
    expect(brand.href).toBe("https://example.org/menisk/fr/?from=a");
    page.address = "https://example.org/menisk/?from=a";
    const plain = clickOn(brand);
    brand.onclick?.(plain);
    expect([plain.answered, scrolled]).toEqual([true, [{ top: 0 }]]);
    expect(replaced).toEqual(["/menisk/?from=a", "/menisk/?from=a"]);
  });

  test("a click on the brand with a key held, or another button, is the browser's", () => {
    showHeader({}, "Sections");
    for (const held of [
      { metaKey: true },
      { ctrlKey: true },
      { shiftKey: true },
      { altKey: true },
      { button: 1 },
    ]) {
      const click = clickOn(brand, held);
      brand.onclick?.(click);
      expect([held, click.answered]).toEqual([held, false]);
    }
    expect([scrolled, replaced]).toEqual([[], []]);
  });
});

describe("a change of view", () => {
  const marks = () => ({ ...page.document.documentElement.dataset });

  test("marks the page with its kind while it moves, and no longer", async () => {
    let made = false;
    const over = change("page", () => {
      made = true;
    });
    expect(made).toBe(true);
    expect(moving.at(-1)).toEqual({ change: "page" });
    expect(marks()).toEqual({ change: "page" });
    moves.at(-1)?.();
    await over;
    expect(marks()).toEqual({});
  });

  test("a change made while another moves keeps its own marks", async () => {
    const earlier = change("theme", () => {});
    const later = change("page", () => {});
    moves[0]?.();
    await earlier;
    expect(marks()).toEqual({ change: "page" });
    moves[1]?.();
    await later;
    expect(marks()).toEqual({});
  });

  test("says nothing of a motion that another took the place of, and reports any other refusal", async () => {
    const heard: unknown[] = [];
    const reported = globalThis.reportError;
    const refusals = [
      new DOMException("Transition was skipped", "AbortError"),
      new DOMException("two elements have one name", "InvalidStateError"),
    ];
    Object.assign(globalThis, { reportError: (error: unknown) => heard.push(error) });
    try {
      for (const refusal of refusals) {
        page.document.startViewTransition = (update) => {
          update();
          return { ready: Promise.reject(refusal), finished: Promise.resolve() };
        };
        await change("theme", () => {});
      }
      expect(heard).toEqual(refusals.slice(1));
    } finally {
      Object.assign(globalThis, { reportError: reported });
    }
  });

  test("is made at once for a language, and for who asks for less movement", async () => {
    let made = 0;
    await change("language", () => void made++);
    wish.turn(true);
    await change("theme", () => void made++);
    expect(made).toBe(2);
    expect(moving).toEqual([]);
    expect(marks()).toEqual({});
  });
});

describe("the parts of a page", () => {
  const words = { copy: "Copy", copied: "Copied" };

  test("the lines to copy are copied one under the other", async () => {
    jest.useFakeTimers();
    const box = make("div.command");
    const shown = showCommand(box, ["one", "two"], words);
    expect(childTextsOf(shown)).toEqual(["one", "two"]);
    box.click();
    await Promise.resolve();
    expect(copied).toEqual(["one\ntwo"]);
    jest.useRealTimers();
  });

  test("every box of lines to copy is laid out by one rule, with the prompt and the button under them on a phone", async () => {
    const box = make("div.command");
    showCommand(box, ["one"], words);
    const [, lines] = typedWindow("zsh", ["one"], [], words).window.children;
    for (const each of [box, lines?.children[0]])
      expect(each?.classList.contains("copy-lines")).toBe(true);
    const base = await Bun.file(join(import.meta.dir, "..", "site", "kit", "base.css")).text();
    const rules = rulesOf(base);
    const of = (selector: string) => rules.filter((rule) => rule.selector === selector);
    expect(of(".copy-lines code span::before")[0]?.declarations).toContain('content: "$ "');
    const narrow = of(".copy-lines").find((rule) => rule.within.length > 0);
    expect(narrow?.within).toEqual(["@media (max-width: 700px)"]);
    expect(narrow?.declarations).toContain("flex-direction: column");
    // A look never lays the box out again.
    for (const { selector, declarations } of rules)
      if (selector === ".command" || selector === ".typed")
        expect(declarations.filter((one) => /^(display|flex-direction|gap):/.test(one))).toEqual(
          [],
        );
  });

  // A part waits beside the page before it comes in. Clipped by the body, whose overflow is the window's, it would still
  // widen the page of a phone.
  test("what stands beside the page is cut by the page itself, never by the body", async () => {
    const base = await Bun.file(join(import.meta.dir, "..", "site", "kit", "base.css")).text();
    const cutting = rulesOf(base).filter((rule) => rule.declarations.includes("overflow-x: clip"));
    expect(cutting.map(({ selector }) => selector)).toEqual(["main"]);
  });

  // What a page of reading must still say, rule by rule: base.css takes these off, or a browser gives them otherwise.
  test.each([
    [".prose ul", "list-style: disc"],
    [".prose ol", "list-style: decimal"],
    [".prose a", "text-decoration: underline var(--accent)"],
    [".prose a", "text-decoration-thickness: var(--aim-thick, auto)"],
    [".prose a", "--aim-thick: var(--aimed) 3px"],
    [".prose pre", "overflow-x: auto"],
    [".prose table", "display: block"],
    [".prose table", "overflow-x: auto"],
    [".prose h4", "font: var(--text-button)"],
    [".prose th:not([align])", "text-align: left"],
    [".prose img", "max-width: 100%"],
    // The names of the facts of a list share one column, as wide as the longest of them.
    [".facts", "grid-template-columns: minmax(0, max-content) minmax(0, 1fr)"],
    [".facts", "font: var(--text-note)"],
    [".facts dt", "font-weight: 700"],
    [".facts > div", "grid-template-columns: subgrid"],
    [
      "#docs-text code:not(pre *, .prose table *),\n.prose a:not(table *)",
      "overflow-wrap: anywhere",
    ],
    ["#docs-body", "grid-template-columns: var(--rail-width) minmax(0, 1fr)"],
    ["#docs-body", "max-width: var(--reading-width)"],
    ["#docs-body", "gap: var(--rail-gap)"],
    // The space above a part and what a link to it takes off are one name: the first part has none of either.
    ["#docs-text .part", "padding-top: var(--part-space)"],
    ["#docs-text .part", "scroll-margin-top: calc(var(--space-4) - var(--part-space))"],
    ["#docs-text .part:first-child", "--part-space: 0px"],
  ])("a page of reading keeps %s { %s }", async (selector, declaration) => {
    const docs = await Bun.file(join(import.meta.dir, "..", "site", "kit", "docs.css")).text();
    expect(rulesOf(docs).find((rule) => rule.selector === selector)?.declarations).toContain(
      declaration,
    );
  });

  // Inherited, so no other rule may give it to what holds a line of code: a cell of a table would cut a command in two.
  test("nothing else of a page of reading breaks a word anywhere", async () => {
    const docs = await Bun.file(join(import.meta.dir, "..", "site", "kit", "docs.css")).text();
    const breaking = rulesOf(docs).filter((rule) =>
      rule.declarations.some((one) => one.startsWith("overflow-wrap")),
    );
    expect(breaking).toHaveLength(1);
  });

  test("no part of a page of reading says its space above twice", async () => {
    const docs = await Bun.file(join(import.meta.dir, "..", "site", "kit", "docs.css")).text();
    const first = rulesOf(docs).find((rule) => rule.selector === "#docs-text .part:first-child");
    expect(first?.declarations.filter(Boolean)).toEqual(["--part-space: 0px"]);
  });

  test("each font of the stylesheet comes with its licence", async () => {
    const scale = await Bun.file(join(import.meta.dir, "..", "site", "kit", "scale.css")).text();
    const families = [...scale.matchAll(/font-family: (\w+);/g)].map(([, family = ""]) => family);
    expect(Object.keys(FONT_LICENCES).toSorted()).toEqual(families.toSorted());
    for (const [font, name] of Object.entries(FONT_LICENCES)) {
      const licence = licenceFiles().find((one) => one.name === name);
      const text = licence && (await Bun.file(licence.from).text());
      expect(text).toContain(`The ${font} Project`);
      // Its last words: the file is there whole.
      expect(text).toContain("OTHER DEALINGS IN THE FONT SOFTWARE.");
    }
  });

  /** The stylesheet of Menisk's pages as they are published: every sheet of the list, bundled and minified. */
  async function published(): Promise<string> {
    const { outputs } = await Bun.build({
      entrypoints: [join(import.meta.dir, "..", "site", "styles.css")],
      minify: true,
    });
    const sheet = outputs.find(({ path }) => path.endsWith(".css"));
    if (!sheet) throw new Error("the build of the styles wrote no stylesheet");
    return sheet.text();
  }

  test("nothing answers the pointer on a screen a finger touches", async () => {
    const sheet = await published();
    expect(sheet).toContain(":hover");
    expect(stuckHovers(sheet)).toEqual([]);
    expect(
      stuckHovers("a:hover{x:1}@media (width<9px){b:hover{x:1}}@media (hover:hover){c:hover{x:1}}"),
    ).toEqual(["a:hover", "b:hover"]);
  });

  // An empty value a minifier dropped would leave every aimed link as it rests.
  test("the published sheet keeps the value that says a link is aimed at", async () => {
    const aimed = rulesOf(await published())
      .filter(({ declarations }) => declarations.some((one) => /^--aimed:\s*$/.test(one)))
      .map(({ within, selector }) => [...within, selector]);
    // The pointer only where there is one, the keyboard everywhere.
    expect(aimed).toEqual([["@media (hover:hover)", "a:hover"], ["a:focus-visible"]]);
  });

  test("each look of an aimed link is named and read in the same rule", async () => {
    const namesIn = (declarations: readonly string[], pattern: RegExp) =>
      [
        ...new Set(Array.from(declarations.join(";").matchAll(pattern), ([, name = ""]) => name)),
      ].toSorted();
    const rules = rulesOf(await published()).map(({ selector, declarations }) => ({
      selector,
      named: namesIn(declarations, /(?:^|;)\s*(--aim-[\w-]+)\s*:/g),
      read: namesIn(declarations, /var\(\s*(--aim-[\w-]+)/g),
    }));
    expect(rules.filter(({ named }) => named.length > 0).length).toBeGreaterThan(5);
    for (const { selector, named, read } of rules)
      expect([selector, read]).toEqual([selector, named]);
  });

  test("the width of a page of reading holds the gap between its rail and its text", async () => {
    const scale = await Bun.file(join(import.meta.dir, "..", "site", "kit", "scale.css")).text();
    expect(rootOf(scale).get("--reading-width")).toContain("var(--rail-gap)");
  });

  test("a column that Markdown aligns is not set over by the page", async () => {
    const docs = await Bun.file(join(import.meta.dir, "..", "site", "kit", "docs.css")).text();
    const cells = rulesOf(docs).find((rule) => rule.selector === ".prose :is(th, td)");
    expect(cells?.declarations.join(";")).not.toContain("text-align");
  });

  test("a typed window holds its lines, then everything they print", () => {
    const { window } = typedWindow("zsh", ["run"], ["first", "second"], words);
    const [, lines] = window.children;
    if (!lines) throw new Error("the window has no lines");
    expect(childTextsOf(lines)).toEqual(["runCopy", "first", "second"]);
  });

  test("a part of the hero moves its own way when it has one, else it rises", () => {
    const own = make("span");
    const block = make("p");
    const drop: Keyframe[] = [{ opacity: 0 }];
    const sequence = heroSequence(wordByWord("a", own), [block], new Map([[own, drop]]));
    const movesOf = (element: HTMLElement) =>
      sequence.find((one) => one.element === element)?.keyframes;
    expect(movesOf(own)).toBe(drop);
    expect(movesOf(block)).not.toBe(drop);
    expect(movesOf(block)?.length).toBe(2);
  });

  /** Two parts of 400 one under the other, and their links: `goTo` moves the reader down them. */
  function twoParts() {
    let gone = 0;
    const parts = [0, 400].map((top, at) => {
      const part = Object.assign(new FakeElement("section"), { id: `part-${at}` });
      part.getBoundingClientRect = () => ({
        left: 0,
        top: top + 500 - gone,
        width: 0,
        height: 400,
      });
      return part;
    });
    const marks: { read: string; current?: string | undefined }[] = parts.map(() => ({ read: "" }));
    // The links are found by the part they name, in whatever order they stand.
    const links = marks.map((mark, at) => {
      const link = new FakeElement("a");
      link.getAttribute = () => `#part-${at}`;
      link.style.setProperty = (_?: string, value?: string) => {
        mark.read = value ?? "";
      };
      link.setAttribute = (_?: string, value?: string) => {
        mark.current = value;
      };
      link.removeAttribute = () => {
        mark.current = undefined;
      };
      return link;
    });
    elementOf("docs-text").querySelectorAll = () => parts;
    elementOf("docs-rail").querySelectorAll = () => links.toReversed();
    return {
      goTo: (to: number) => {
        gone = to;
      },
      shown: () => marks.map(({ read, current }) => [Number(read), current]),
    };
  }

  test("the contents mark the part being read, and fill its link as far as the reader has gone", () => {
    const { goTo, shown } = twoParts();
    // Above the first part, the first is the one being read, filled enough to be seen.
    markContents();
    expect(shown()).toEqual([
      [0.04, "location"],
      [0, undefined],
    ]);
    // The reader reads at 360 of a window of 900: half of the second part is above that line.
    goTo(740);
    markContents();
    expect(shown()).toEqual([
      [0, undefined],
      [0.5, "location"],
    ]);
    // Past the end of the last part, its link is full and no more.
    goTo(2000);
    markContents();
    expect(shown()[1]).toEqual([1, "location"]);
  });

  test("the contents follow the reader as the page is scrolled", async () => {
    const atNextFrame = globalThis.requestAnimationFrame;
    const from = browser.listeners.length;
    // A run of its own, so that the file is loaded in this page and what it listens to is heard.
    await import(`${join(import.meta.dir, "..", "site", "kit", "contents.ts")}?scrolled`);
    const { goTo, shown } = twoParts();
    goTo(740);
    globalThis.requestAnimationFrame = (react) => {
      react(0);
      return 0;
    };
    try {
      for (const one of browser.listeners.slice(from))
        if (one.type === "scroll") one.listener({ target: null });
    } finally {
      globalThis.requestAnimationFrame = atNextFrame;
    }
    expect(shown()[1]).toEqual([0.5, "location"]);
  });

  test("a choice that is made again keeps the focus among its buttons, a language among its links", () => {
    const box = make("div");
    offer(box, ["a", "b"], 0, () => {});
    expect(browser.focused()).toBeUndefined();
    const [button] = box.children;
    if (!(button instanceof FakeElement)) throw new Error("no button");
    button.focus();
    offer(box, ["a", "b"], 1, () => {});
    const [, chosen] = box.children;
    expect<unknown>(browser.focused()).toBe(chosen);

    const languages = elementOf("languages");
    const show = (code: "en" | "fr") =>
      offerLanguages(LANGUAGE, { en: "English", fr: "Français" }, code, () => {});
    show("en");
    languages.children[1]?.focus();
    show("fr");
    expect<unknown>(browser.focused()).toBe(languages.children[1]);
  });
});

// Another site: other languages, one page more, its colour under another name.
describe("the head of the pages of a site", () => {
  const sitePages = (guide: readonly ["en", ..."de"[]]) =>
    pagesOf<"home" | "guide", "de" | "en">({
      defaultLanguage: "de",
      pages: {
        home: { folder: "", languages: ["de", "en"] },
        guide: { folder: "help/guide", languages: guide },
      },
    });
  const facts = {
    address: "https://example.org/x/",
    name: "X & Y",
    author: AUTHOR,
    image: { file: "card.png", width: 2, height: 1 },
    pages: sitePages(["en", "de"]),
    locales: { de: "de_DE", en: "en_GB" },
    theme: THEME,
    paper: "--ground",
    textOf: (kind: "home" | "guide", language: "de" | "en") => ({
      title: `${kind} "${language}" <`,
      description: "</script>",
      imageAlt: "a",
    }),
    software: SOFTWARE,
  };
  const site = heads<"home" | "guide", "de" | "en">(facts);
  const body = (ids: string[], marks = "") =>
    `<body${marks}><a class="brand">x</a>${ids.map((id) => `<p id="${id}"></p>`).join("")}`;
  const start = '<html lang="de"><title>t</title><link href="./a.css">';
  const script = '<script type="module" src="./m.ts"></script>';
  const home = start + body([...PAGE_IDS, ...HOME_IDS]) + script;
  const guide = start + body([...PAGE_IDS, ...DOC_IDS], ' data-home="%%HOME%%"') + script;

  test("writes each page in its language folder, with its way back to the files", () => {
    const inFolder = site.pageIn(guide, "guide", "en");
    expect(inFolder.file).toBe("en/help/guide/index.html");
    expect(inFolder.html).toStartWith('<html lang="en">');
    expect(inFolder.html).toContain('<link href="../../../a.css">');
    expect(site.pageIn(home, "home", "").file).toBe("index.html");
    expect(site.pageIn(home, "home", "").html).toContain('<link href="./a.css">');
    expect(site.allPages()).toHaveLength(6);
    expect(site.sitemap()).toContain("<loc>https://example.org/x/en/help/guide/</loc>");
  });

  test("gives a kind of page written in one language no folder of another and no alternate", () => {
    const one = heads<"home" | "guide", "de" | "en">({ ...facts, pages: sitePages(["en"]) });
    expect(one.allPages()).toEqual([
      { kind: "home", language: "" },
      { kind: "home", language: "de" },
      { kind: "home", language: "en" },
      { kind: "guide", language: "" },
    ]);
    const { file, html } = one.pageIn(guide, "guide", "");
    expect(file).toBe("help/guide/index.html");
    // It is in its one language, not in the default one of the site.
    expect(html).toStartWith('<html lang="en">');
    expect(html).toContain("<title>guide &quot;en&quot; &lt;</title>");
    expect(html).toContain('<meta property="og:locale" content="en_GB">');
    expect(html).not.toContain("alternate");
    expect(one.pageIn(home, "home", "").html).toContain('hreflang="x-default"');
    expect(one.sitemap()).toContain(
      "  <url>\n    <loc>https://example.org/x/help/guide/</loc>\n  </url>\n",
    );
  });

  test("escapes what it writes, and describes the home page only", () => {
    const { html } = site.pageIn(home, "home", "en");
    expect(html).toContain("<title>home &quot;en&quot; &lt;</title>");
    expect(html).toContain('content="X &amp; Y"');
    const [json = ""] = textsOf(html, 'script[type="application/ld+json"]');
    expect(json).toContain('"description":"\\u003c/script>"');
    expect(parseJson(json)).toEqual({
      "@context": "https://schema.org",
      "@type": "SoftwareApplication",
      name: facts.name,
      description: "</script>",
      inLanguage: "en",
      url: "https://example.org/x/en/",
      image: "https://example.org/x/card.png",
      operatingSystem: SOFTWARE.operatingSystem,
      applicationCategory: "DeveloperApplication",
      offers: { "@type": "Offer", price: 0, priceCurrency: "USD" },
      license: SOFTWARE.license,
      sameAs: SOFTWARE.source,
      author: { "@type": "Person", ...facts.author },
    });
    expect(site.pageIn(guide, "guide", "en").html).not.toContain("ld+json");
  });

  test("follows the script of every page, which holds back its first paint", () => {
    for (const { html } of [site.pageIn(home, "home", ""), site.pageIn(guide, "guide", "en")])
      expect(html.match(/<script type="module" blocking="render" onload=/g)?.length).toBe(1);
    expect(() => site.pageIn(home.replace(script, ""), "home", "")).toThrow("0 times");
  });

  test("takes the colour of the page from the name the site gives", () => {
    const { html } = site.pageIn(home, "home", "");
    expect(html).toContain('content="#fff" media="(prefers-color-scheme: light)"');
    expect(html).toContain('content="oklch(0.19 0.045 250)" media="(prefers-color-scheme: dark)"');
    expect(() => heads({ ...facts, theme: THEME.replace("--paper: 1px;", "") })).toThrow("--paper");
    expect(() => heads({ ...facts, theme: "" })).toThrow("no theme");
  });

  test("refuses a page that does not hold what the kit reaches for", () => {
    expect(() => site.pageIn(home.replace("<title>t</title>", ""), "home", "")).toThrow("0 times");
    expect(() => site.pageIn(`${home}<title>u</title>`, "home", "")).toThrow("2 times");
    expect(() => site.pageIn(home.replace('lang="de"', "lang=de"), "home", "")).toThrow("0 times");
    expect(() => site.pageIn(guide, "home", "")).toThrow("hero");
    expect(() => site.pageIn(home, "guide", "")).toThrow("data-home");
    for (const homeward of ['data-home="./"', "data-home='./'", "data-home=./", "data-home"])
      expect(() => site.pageIn(home.replace("<body", `<body ${homeward}`), "home", "")).toThrow(
        "the home page holds data-home",
      );
    expect(() => site.pageIn(guide.replace('<p id="docs-rail"></p>', ""), "guide", "")).toThrow(
      "docs-rail",
    );
    expect(() => requireHtml(home.replace('class="brand"', 'class="brandy"'), true)).toThrow(
      "a.brand",
    );
    expect(() =>
      requireHtml(home.replace('<p id="nav"></p>', '<!-- <p id="nav">\n</p> -->'), true),
    ).toThrow("nav");
  });

  test("reads a pair of colours, after statements and through var()", () => {
    const sheet = (value: string) => `@import "a.css"; @layer a, b; :root { --ground: ${value}; }`;
    expect(paperOf(sheet("light-dark(rgb(0, 0, 0), #000)"), "--ground").light).toBe("rgb(0, 0, 0)");
    for (const wrong of ["#fff", "light-dark(#fff)", "light-dark(#fff, var(--gone))"])
      expect(() => paperOf(sheet(wrong), "--ground")).toThrow();
  });

  test("says the language of an address, however the folder is written", () => {
    const pages = sitePages(["en", "de"]);
    const { languageOf } = languagesOf(pages);
    for (const path of ["/x/en/help/guide/", "/x/en/help/guide/index.html", "/x/en/help/guide"])
      expect(languageOf(path)).toBe("en");
    expect(languageOf("/x/help/guide/")).toBeUndefined();
    expect(pages.addressIn("/x/en/help/guide/", "de")).toBe("/x/de/help/guide/");
    expect(pages.addressIn("/x", "en")).toBe("/x/en/");
  });

  // Several sites of one owner are served in folders of one origin: a visitor from another one has not seen this one.
  test.each([
    ["", true],
    ["https://elsewhere.org/x/", true],
    ["https://example.org/", true],
    ["https://example.org/other/", true],
    ["https://example.org/x-other/", true],
    ["https://example.org/x/", false],
    ["https://example.org/x/de/help/guide/", false],
  ])("a visitor led by '%s' is one from outside: %p", (referrer, outside) => {
    const { cameFromOutside } = languagesOf(sitePages(["en"]));
    Object.assign(document, { referrer });
    for (const address of ["https://example.org/x/", "https://example.org/x/de/"]) {
      page.address = address;
      expect([address, cameFromOutside()]).toEqual([address, outside]);
    }
  });

  test("a page written in one language offers no switch, and opens in that language", () => {
    const site = languagesOf(sitePages(["en"]));
    const { offered, first, languageOf } = site;
    keep("language", "de");
    page.address = "https://example.org/x/help/guide/";
    expect([first(), offered()]).toEqual(["en", []]);
    offerLanguages(site, { de: "Deutsch", en: "English" }, "en", () => {});
    expect(elementOf("languages").children).toHaveLength(0);
    expect(languageOf("/x/de/help/guide/")).toBeUndefined();
    page.address = "https://example.org/x/";
    expect([first(), offered()]).toEqual(["de", ["de", "en"]]);
  });
});
