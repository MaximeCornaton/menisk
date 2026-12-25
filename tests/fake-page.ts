// A browser in memory, as much of one as the site touches: the kit's parts and the pages themselves run against it.
import { afterAll, beforeEach } from "bun:test";
import { installWish, wish } from "./wish.ts";

type Listener = (event: { target: unknown }) => void;

/** The address every test starts from. */
const HOME = "https://example.org/menisk/";

/**
 * Installs the browser for the test file that calls it, anew before each test, and takes it away after the file.
 * Returns what the tests ask of it and tell it.
 */
export function fakeBrowser() {
  let focused: FakeElement | undefined;
  /** What the browser was asked to do. */
  const replaced: string[] = [];
  const pushed: string[] = [];
  const copied: string[] = [];
  const scrolled: ScrollToOptions[] = [];
  /** The elements the page was brought to. */
  const reached: FakeElement[] = [];
  /** What was asked for the next frame. None is dropped: who asked once does not ask again until it has run. */
  const asked: FrameRequestCallback[] = [];
  /** The way to the icon at each change of address: it is read again then. */
  const iconAtChange: (string | null)[] = [];
  /** The marks of the page while each change of view was made, and the end of each, in the test's hands. */
  const moving: Record<string, string>[] = [];
  const moves: (() => void)[] = [];
  /** What listens to the window and to the document, in the order it was added. */
  const listeners: { to: "window" | "document"; type: string; listener: Listener }[] = [];

  /** A click on `target`, with the keys held that are said: it remembers whether the page answered it itself. */
  const clickOn = (target: unknown = null, held: Partial<MouseEvent> = {}) => {
    const event = {
      button: 0,
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      ...held,
      target,
      answered: false,
      preventDefault: () => {
        event.answered = true;
      },
    };
    return event;
  };

  /** As much of an element as the site touches. */
  class FakeElement {
    readonly children: FakeElement[] = [];
    readonly attributes = new Map<string, string>();
    readonly dataset: Record<string, string> = {};
    readonly style = { setProperty: () => {} };
    lang = "";
    readonly classes = new Set<string>();
    readonly classList = {
      add: (...names: string[]) => {
        for (const name of names) this.classes.add(name);
      },
      contains: (name: string) => this.classes.has(name),
      toggle: () => {},
      remove: () => {},
    };
    private readonly heard: Listener[] = [];
    onclick: ((event: ReturnType<typeof clickOn>) => void) | undefined;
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
    prepend(...nodes: FakeElement[]): void {
      this.children.unshift(...nodes);
    }
    replaceChildren(...nodes: FakeElement[]): void {
      this.children.splice(0, this.children.length, ...nodes);
    }
    querySelector(_selector: string): FakeElement | null {
      return null;
    }
    querySelectorAll(): FakeElement[] {
      return [];
    }
    /** Every element under this one that has the class. */
    having(name: string): FakeElement[] {
      return this.children.flatMap((one) => [
        ...(one.classes.has(name) ? [one] : []),
        ...one.having(name),
      ]);
    }
    setAttribute(name: string, value: string): void {
      this.attributes.set(name, value);
    }
    getAttribute(name: string): string | null {
      return this.attributes.get(name) ?? null;
    }
    toggleAttribute(): void {}
    remove(): void {}
    removeAttribute(): void {}
    closest(): FakeElement | null {
      return this.dataset.doc ? this : null;
    }
    addEventListener(_: string, listener: Listener): void {
      this.heard.push(listener);
    }
    click(): void {
      for (const listener of this.heard) listener({ target: this });
    }
    getBoundingClientRect(): { left: number; top: number; width: number; height: number } {
      return { left: 0, top: 0, width: 0, height: 0 };
    }
    getContext(): null {
      return null;
    }
    contains(other: unknown): boolean {
      return this === other || this.children.some((one) => one.contains(other));
    }
    focus(): void {
      focused = this;
    }
    scrollIntoView(): void {
      reached.push(this);
    }
  }

  const icon = new FakeElement("link");
  const brand = new FakeElement("a");
  /** The elements of the page that have an id, made as they are asked for. */
  const byId = new Map<string, FakeElement>();
  const elementOf = (id: string): FakeElement => {
    const element = byId.get(id) ?? new FakeElement("div");
    byId.set(id, element);
    return element;
  };
  /** A change of view of a browser that has them: made at once, its motion over when the test says so. */
  const startViewTransition = (update: () => void) => {
    moving.push({ ...page.document.documentElement.dataset });
    update();
    const { promise, resolve } = Promise.withResolvers<void>();
    moves.push(resolve);
    return { ready: Promise.resolve(), finished: promise };
  };
  const listen = (to: "window" | "document") => (type: string, listener: Listener) => {
    listeners.push({ to, type, listener });
  };
  const page = {
    address: HOME,
    /** What `<base href>` of the page says; empty on a page that says none. */
    base: "",
    stored: new Map<string, string>(),
    document: {
      title: "",
      referrer: "",
      get baseURI() {
        return new URL(page.base, page.address).href;
      },
      get activeElement() {
        return focused;
      },
      documentElement: new FakeElement("html"),
      body: new FakeElement("body"),
      getElementById: (id: string): FakeElement | null => elementOf(id),
      addEventListener: listen("document"),
      startViewTransition,
      createElement: (tag: string) => new FakeElement(tag),
      createElementNS: (_: string, tag: string) => new FakeElement(tag),
      createTextNode: (text: string) =>
        Object.assign(new FakeElement("#text"), { textContent: text }),
      querySelectorAll: (selector: string) =>
        selector === "a.brand" ? [brand] : selector === 'link[rel="icon"]' ? [icon] : [],
    },
  };
  const location = () => new URL(page.address);
  const moved = (to: string[], address: string) => {
    iconAtChange.push(icon.getAttribute("href"));
    to.push(address);
    page.address = new URL(address, page.address).href;
  };
  /** An observer that never reports: nothing of a page in memory is seen or resized. */
  class Unseen {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  }
  const globals: Record<string, unknown> = {
    scrollY: 0,
    innerWidth: 1440,
    innerHeight: 900,
    scrollTo: (to: ScrollToOptions) => scrolled.push(to),
    addEventListener: listen("window"),
    window: { addEventListener: listen("window") },
    Element: FakeElement,
    ResizeObserver: Unseen,
    IntersectionObserver: Unseen,
    requestAnimationFrame: (react: FrameRequestCallback) => asked.push(react),
    cancelAnimationFrame: () => {},
    getComputedStyle: () => ({ getPropertyValue: () => "" }),
    document: page.document,
    location: {
      get origin() {
        return location().origin;
      },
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
      replaceState: (_: unknown, __: string, address: string) => moved(replaced, address),
      pushState: (_: unknown, __: string, address: string) => moved(pushed, address),
    },
    localStorage: {
      getItem: (key: string) => page.stored.get(key) ?? null,
      setItem: (key: string, value: string) => page.stored.set(key, value),
    },
    navigator: {
      language: "de-DE",
      userAgent: "",
      clipboard: { writeText: async (text: string) => void copied.push(text) },
    },
  };
  const before = new Map(
    Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]),
  );
  installWish();
  for (const [name, value] of Object.entries(globals))
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  afterAll(() => {
    for (const [name, was] of before)
      if (was) Object.defineProperty(globalThis, name, was);
      else Reflect.deleteProperty(globalThis, name);
  });
  beforeEach(() => {
    page.address = HOME;
    page.document.referrer = "";
    page.base = "";
    page.stored.clear();
    page.document.title = "";
    page.document.startViewTransition = startViewTransition;
    page.document.documentElement.lang = "";
    brand.attributes.clear();
    for (const list of [replaced, pushed, copied, scrolled, reached, iconAtChange, moving, moves])
      list.length = 0;
    for (const element of [page.document.documentElement, page.document.body])
      for (const name of Object.keys(element.dataset)) delete element.dataset[name];
    byId.clear();
    icon.setAttribute("href", "./favicon.svg");
    wish.turn(false);
    focused = undefined;
  });

  return {
    FakeElement,
    page,
    icon,
    brand,
    elementOf,
    replaced,
    pushed,
    copied,
    scrolled,
    reached,
    clickOn,
    iconAtChange,
    moving,
    moves,
    listeners,
    focused: () => focused,
    nextFrame: () => {
      for (const react of asked.splice(0)) react(0);
    },
  };
}
