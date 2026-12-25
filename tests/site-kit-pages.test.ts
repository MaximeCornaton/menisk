import { afterAll, beforeEach, describe, expect, jest, test } from "bun:test";
import { join } from "node:path";
import { STORE } from "../site/kept.ts";
import { showCommand } from "../site/kit/command.ts";
import { rulesOf } from "../site/kit/css.ts";
import { make, offer } from "../site/kit/dom.ts";
import { heads, paperOf } from "../site/kit/head.ts";
import { heroSequence, wordByWord } from "../site/kit/hero.ts";
import { storeOf } from "../site/kit/kept.ts";
import { languagesOf } from "../site/kit/language.ts";
import { lightsIn } from "../site/kit/light.ts";
import { BASE_NAMES, HOME_NAMES, requireHtml } from "../site/kit/names.ts";
import { typedWindow } from "../site/kit/typed.ts";
import { addressIn, first, settle } from "../site/language.ts";

// What the kit does for a site, through its public functions, with a page and a store that stand for the browser's.

/** As much of an element as the kit touches. */
class FakeElement {
  readonly children: FakeElement[] = [];
  readonly attributes = new Map<string, string>();
  readonly dataset: Record<string, string> = {};
  readonly style = { setProperty: () => {} };
  readonly classList = { add: () => {}, toggle: () => {} };
  private readonly heard: ((event: { target: FakeElement }) => void)[] = [];
  private text = "";
  constructor(readonly tag: string) {}
  get textContent(): string {
    return this.text + this.children.map((one) => one.textContent).join("");
  }
  set textContent(text: string) {
    this.text = text;
    this.children.length = 0;
  }
  get href(): string {
    return new URL(this.attributes.get("href") ?? "", page.address).href;
  }
  append(...nodes: (FakeElement | string)[]): void {
    for (const node of nodes) {
      if (typeof node !== "string") this.children.push(node);
      else this.text += node;
    }
  }
  replaceChildren(...nodes: FakeElement[]): void {
    this.children.splice(0, this.children.length, ...nodes);
  }
  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }
  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }
  addEventListener(_: string, listener: (event: { target: FakeElement }) => void): void {
    this.heard.push(listener);
  }
  click(): void {
    for (const listener of this.heard) listener({ target: this });
  }
  contains(other: unknown): boolean {
    return this === other || this.children.some((one) => one.contains(other));
  }
  focus(): void {
    focused = this;
  }
}

const icon = new FakeElement("link");
/** What the fake browser was asked to do, and what holds the focus. */
const replaced: string[] = [];
const copied: string[] = [];
let focused: FakeElement | undefined;
const page = {
  address: "https://example.org/menisk/",
  stored: new Map<string, string>(),
  document: {
    get activeElement() {
      return focused;
    },
    documentElement: new FakeElement("html"),
    createElement: (tag: string) => new FakeElement(tag),
    createTextNode: (text: string) =>
      Object.assign(new FakeElement("#text"), { textContent: text }),
    querySelectorAll: () => [icon],
  },
};
const location = () => new URL(page.address);
const browser: Record<string, unknown> = {
  document: page.document,
  location: {
    get pathname() {
      return location().pathname;
    },
    get search() {
      return location().search;
    },
    get hash() {
      return location().hash;
    },
  },
  history: {
    state: null,
    replaceState: (_: unknown, __: string, address: string) => {
      replaced.push(address);
      page.address = new URL(address, page.address).href;
    },
  },
  localStorage: {
    getItem: (key: string) => page.stored.get(key) ?? null,
    setItem: (key: string, value: string) => page.stored.set(key, value),
  },
  navigator: {
    language: "de-DE",
    clipboard: { writeText: async (text: string) => void copied.push(text) },
  },
};
const before = new Map(
  Object.keys(browser).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]),
);
for (const [name, value] of Object.entries(browser))
  Object.defineProperty(globalThis, name, { value, configurable: true });
afterAll(() => {
  for (const [name, was] of before)
    if (was) Object.defineProperty(globalThis, name, was);
    else Reflect.deleteProperty(globalThis, name);
});
beforeEach(() => {
  page.address = "https://example.org/menisk/";
  page.stored.clear();
  replaced.length = 0;
  copied.length = 0;
  focused = undefined;
});

const textsOf = (element: Element) => Array.from(element.children, (one) => one.textContent ?? "");

describe("what the reader chose", () => {
  // A change of these names loses every reader's choice.
  test("is kept under the names Menisk's readers already have", () => {
    lightsIn(STORE).shine("night");
    settle("fr");
    expect([...page.stored]).toEqual([
      ["menisk-light", "night"],
      ["menisk-language", "fr"],
    ]);
    storeOf("other").keep("light", "day");
    expect(page.stored.get("other-light")).toBe("day");
  });

  test("the light is written on the page and read back, the system's until one is chosen", () => {
    const lights = lightsIn(STORE);
    expect(lights.lightNow()).toBe("system");
    lights.shine("day");
    expect(document.documentElement.dataset.light).toBe("day");
    expect(lights.lightNow()).toBe("day");
  });

  test("a page opens in the language of its address, then the one kept, then the browser's", () => {
    const other = languagesOf({
      codes: ["en", "de"],
      defaultLanguage: "en",
      store: STORE,
      homeOf: (path) => path,
    });
    expect(other.first()).toBe("de");
    STORE.keep("language", "en");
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
    icon.setAttribute("href", "./favicon.svg");
    settle("fr");
    expect(replaced).toEqual(["/menisk/fr/?from=a#install"]);
    expect(icon.getAttribute("href")).toBe("https://example.org/menisk/favicon.svg");
    settle("fr");
    expect(replaced).toHaveLength(1);
    expect(addressIn("/menisk/fr/", "en")).toBe("/menisk/en/");
  });
});

describe("the parts of a page", () => {
  const words = { copy: "Copy", copied: "Copied" };

  test("the lines to copy are copied one under the other", async () => {
    jest.useFakeTimers();
    const box = make("div.command");
    const shown = showCommand(box, ["one", "two"], words);
    expect(textsOf(shown)).toEqual(["one", "two"]);
    box.click();
    await Promise.resolve();
    expect(copied).toEqual(["one\ntwo"]);
    jest.useRealTimers();
  });

  test("each line to copy and to type stands after its prompt", async () => {
    const base = await Bun.file(join(import.meta.dir, "..", "site", "kit", "base.css")).text();
    for (const selector of [".command code span::before", ".typed code span::before"])
      expect(rulesOf(base).find((rule) => rule.selector === selector)?.declarations).toContain(
        'content: "$ "',
      );
  });

  test("a typed window holds its lines, then everything they print", () => {
    const { window } = typedWindow("zsh", ["run"], ["first", "second"], words);
    const [, lines] = window.children;
    if (!lines) throw new Error("the window has no lines");
    expect(textsOf(lines)).toEqual(["runCopy", "first", "second"]);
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

  test("a choice that is made again keeps the focus among its buttons", () => {
    const box = make("div");
    offer(box, ["a", "b"], 0, () => {});
    expect(focused).toBeUndefined();
    const [button] = box.children;
    if (!(button instanceof FakeElement)) throw new Error("no button");
    button.focus();
    offer(box, ["a", "b"], 1, () => {});
    const [, chosen] = box.children;
    expect<unknown>(focused).toBe(chosen);
  });
});

// Another site: other languages, one page more, its colour under another name.
describe("the pages of a site", () => {
  const theme = `:root { --hue: 250; --ground: light-dark(#fff, oklch(0.19 0.045 var(--hue)));
    --ink: light-dark(#111, #222); ${[...BASE_NAMES, ...HOME_NAMES]
      .filter((name) => name !== "--ink")
      .map((name) => `${name}: 1px;`)
      .join(" ")} }`;
  const facts = {
    address: "https://example.org/x/",
    name: "X & Y",
    image: { file: "card.png", width: 2, height: 1 },
    languages: ["de", "en"] as const,
    locales: { de: "de_DE", en: "en_GB" },
    defaultLanguage: "de" as const,
    theme,
    paper: "--ground",
    kinds: ["home", "guide"] as const,
    pathOf: (kind: "home" | "guide") => (kind === "home" ? "" : "help/guide/"),
    textOf: (kind: "home" | "guide", language: "de" | "en") => ({
      title: `${kind} "${language}" <`,
      description: "d",
      imageAlt: "a",
    }),
    about: (kind: "home" | "guide") => (kind === "home" ? { name: "</script>" } : undefined),
  };
  const site = heads<"home" | "guide", "de" | "en">(facts);
  const body = (ids: string[], marks = "") =>
    `<body${marks}><a class="brand">x</a>${ids.map((id) => `<p id="${id}"></p>`).join("")}`;
  const ids = ["top", "nav", "about", "lights", "languages", "footer-links"];
  const start = '<html lang="de"><title>t</title><link href="./a.css">';
  const home = start + body([...ids, "hero"]);
  const guide = start + body(ids, ' data-home="../"');

  test("writes each page in its language folder, with its way back to the files", () => {
    const inFolder = site.pageIn(guide, "guide", "en");
    expect(inFolder.file).toBe("en/help/guide/index.html");
    expect(inFolder.html).toStartWith('<html lang="en"><title>');
    expect(inFolder.html).toContain('<link href="../../../a.css">');
    expect(site.pageIn(home, "home", "").file).toBe("index.html");
    expect(site.pageIn(home, "home", "").html).toContain('<link href="./a.css">');
    expect(site.allPages()).toHaveLength(6);
    expect(site.sitemap()).toContain("<loc>https://example.org/x/en/help/guide/</loc>");
  });

  test("escapes what it writes, and describes the home page only", () => {
    const { html } = site.pageIn(home, "home", "en");
    expect(html).toContain("<title>home &quot;en&quot; &lt;</title>");
    expect(html).toContain('content="X &amp; Y"');
    expect(html).toContain('{"name":"\\u003c/script>"}');
    expect(site.pageIn(guide, "guide", "en").html).not.toContain("ld+json");
  });

  test("takes the colour of the page from the name the site gives", () => {
    const { html } = site.pageIn(home, "home", "");
    expect(html).toContain('content="#fff" media="(prefers-color-scheme: light)"');
    expect(html).toContain('content="oklch(0.19 0.045 250)" media="(prefers-color-scheme: dark)"');
    expect(() => heads({ ...facts, theme: theme.replace("--paper: 1px;", "") })).toThrow("--paper");
  });

  test("refuses a page that does not hold what the kit reaches for", () => {
    expect(() => site.pageIn(home.replace("<title>t</title>", ""), "home", "")).toThrow("0 times");
    expect(() => site.pageIn(`${home}<title>u</title>`, "home", "")).toThrow("2 times");
    expect(() => site.pageIn(home.replace('lang="de"', "lang=de"), "home", "")).toThrow("0 times");
    expect(() => site.pageIn(guide, "home", "")).toThrow("hero");
    expect(() => site.pageIn(home, "guide", "")).toThrow("data-home");
    expect(() => requireHtml(home.replace('class="brand"', 'class="brandy"'), true)).toThrow(
      "a.brand",
    );
  });

  test("reads a pair of colours, after statements and through var()", () => {
    const sheet = (value: string) => `@import "a.css"; @layer a, b; :root { --ground: ${value}; }`;
    expect(paperOf(sheet("light-dark(rgb(0, 0, 0), #000)"), "--ground").light).toBe("rgb(0, 0, 0)");
    for (const wrong of ["#fff", "light-dark(#fff)", "light-dark(#fff, var(--gone))"])
      expect(() => paperOf(sheet(wrong), "--ground")).toThrow();
  });

  test("says the language of an address, however the folder is written", () => {
    const { languageOf, addressIn } = languagesOf<"de" | "en">({
      codes: ["de", "en"],
      defaultLanguage: "de",
      store: storeOf("x"),
      homeOf: (path) => path.replace(/help\/guide\/$/, ""),
    });
    for (const path of ["/x/en/help/guide/", "/x/en/help/guide/index.html", "/x/en/help/guide"])
      expect(languageOf(path)).toBe("en");
    expect(languageOf("/x/help/guide/")).toBeUndefined();
    expect(addressIn("/x/en/help/guide/", "de")).toBe("/x/de/help/guide/");
    expect(addressIn("/x", "en")).toBe("/x/en/");
  });
});
