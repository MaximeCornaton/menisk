// The words of a page, written into its HTML as the site is built, for whoever reads it without running it: a crawler,
// a link preview, a reader with no script. The very script of the page runs, in a browser in memory, and each box the
// shell or the frame marks `data-written` is copied into the file, whole: its drawings are part of how its words are
// laid out, and a reader with no script sees them as they end. A page whose script, by its end, has drawn a word that the
// file does not hold is refused; what it draws later (a promise, a timer, a frame, which may measure) is not seen here.
// Each page is written in a process of its own: the modules of a page keep what they made of the browser they were
// loaded in, so no two pages share one.

import { ran, SCRIPT_STATE, SCRIPT_TAG, type ScriptState } from "../script.ts";
import { draw as drawSvg } from "../svg.ts";
import { CONTROL } from "./controls.ts";

/** The reader the pages are drawn for: one who asks for calm, so that nothing moves and everything stands as it ends,
    whose browser says nothing of itself nor of its language, and who loads nothing. */
const UNKNOWN_READER = {
  device: { prefersReducedMotion: "reduce" },
  navigator: { userAgent: "" },
  disableCSSFileLoading: true,
  disableJavaScriptFileLoading: true,
  handleDisabledFileLoadingAsSuccess: true,
};

/** The browser in memory the pages are drawn in, as the site gives it: the kit imports none. */
export interface Browser {
  register(options: { url: string; settings: typeof UNKNOWN_READER }): void;
  unregister(): Promise<void>;
}

const MARK = "data-written";
/** A box that holds nothing but controls, which base.css shows with them. */
const CONTROLS = ".scripted";
const DRAWN: ScriptState = "ran";

/** What only a page laid out on a screen can answer. The browser in memory would answer nought, and nought would be
    written as if it had been measured. */
const MEASURES = [
  "getBoundingClientRect",
  "getClientRects",
  "getBBox",
  "getTotalLength",
  "getPointAtLength",
  "clientWidth",
  "clientHeight",
  "offsetWidth",
  "offsetHeight",
  "offsetTop",
  "offsetLeft",
  "scrollWidth",
  "scrollHeight",
];

/** Makes each measure of the open page an error to read. Returns what gives them back. */
function refuseMeasures(): () => void {
  const given: (() => void)[] = [];
  for (const element of [document.createElement("div"), drawSvg("path")])
    for (let kind = Object.getPrototypeOf(element); kind; kind = Object.getPrototypeOf(kind))
      for (const name of MEASURES) {
        const was = Object.getOwnPropertyDescriptor(kind, name);
        if (!was) continue;
        Object.defineProperty(kind, name, {
          configurable: true,
          get: () => {
            throw new Error(`a page is drawn before it is laid out: nothing reads ${name} then`);
          },
        });
        given.unshift(() => Object.defineProperty(kind, name, was));
      }
  return () => {
    for (const give of given) give();
  };
}

/**
 * Opens `html` at `url` for the unknown reader, does `act` in it, then closes. What `act` runs of a page must be loaded
 * by it and not before: that code reads the browser as soon as it is loaded.
 */
async function inBrowser<Read>(
  browser: Browser,
  html: string,
  url: string,
  act: () => Promise<Read>,
): Promise<Read> {
  browser.register({ url, settings: UNKNOWN_READER });
  let giveBack = () => {};
  try {
    Object.defineProperty(navigator, "language", { value: "" });
    giveBack = refuseMeasures();
    document.write(html);
    return await act();
  } finally {
    giveBack();
    await browser.unregister();
  }
}

const SCRIPT = new RegExp(`${SCRIPT_TAG} src="([^"]+)"`);

/** The script that the shell at `path` runs, as its tag names it: the one a page made from that shell is drawn by. */
export async function scriptOf(path: string): Promise<string> {
  const named = (await Bun.file(path).text()).match(SCRIPT)?.[1];
  if (!named) throw new Error(`${path} runs no script`);
  return Bun.fileURLToPath(new URL(named, Bun.pathToFileURL(path)));
}

/** A page to write: its HTML as built, its address, and its script (`scriptOf`). */
export interface Unwritten {
  html: string;
  url: string;
  script: string;
}

/**
 * Has `artist`, the program of a site that ends in `writeOne`, write the words of one page, in a process of its own.
 * A page already written is given back as it is.
 */
export async function writtenApart(
  artist: string,
  { html, url, script }: Unwritten,
): Promise<string> {
  const run = Bun.spawn([process.execPath, artist, url, script], {
    stdin: new Blob([html]),
    stderr: "pipe",
  });
  const [code, words, errors] = await Promise.all([
    run.exited,
    new Response(run.stdout).text(),
    new Response(run.stderr).text(),
  ]);
  if (code !== 0) throw new Error(`${url} was not written: ${errors}`);
  return words;
}

/** The whole work of such a process: reads its page, runs the script of the page, and gives it back with its words. */
export async function writeOne(browser: Browser): Promise<void> {
  const [url = "", script = ""] = Bun.argv.slice(2);
  const html = await Bun.stdin.text();
  const words = await inBrowser(browser, html, url, async () => {
    const root = document.documentElement;
    const { lang } = root;
    // Loaded at one go, as `import` would not: a script whose end must be waited for is refused, since its page would be
    // drawn in front of the reader.
    require(script);
    if (root.getAttribute(SCRIPT_STATE) !== DRAWN)
      throw new Error(`its script does not end by ${ran.name}()`);
    requireMarked();
    // The head was written in the language the build gives the page, the words are in the one its script finds.
    if (root.lang !== lang)
      throw new Error(`its head is in "${lang}", its words in "${root.lang}"`);
    const page = [...document.querySelectorAll(`[${MARK}]`)].reduce(filled, html);
    requireSaid(page);
    return page;
  });
  await Bun.write(Bun.stdout, words);
}

/** `html` with `box`, as drawn, in place of the element it is in the file, whatever that one holds. */
function filled(html: string, box: Element): string {
  if (!box.id) throw new Error(`a box marked ${MARK} has no id`);
  let found = 0;
  const page = new HTMLRewriter()
    .on(`[id="${box.id}"]`, {
      element(element) {
        found++;
        element.replace(box.outerHTML, { html: true });
      },
    })
    .transform(html);
  if (found !== 1) throw new Error(`the page holds #${box.id} ${found} times, not once`);
  return page;
}

/** Refuses a box of controls alone that is not said to be one, nor stands in one: its controls not shown, it would stand
    empty. The boxes are read as drawn, since the file may hold them before their controls are in them. */
function requireMarked(): void {
  for (const control of document.querySelectorAll(CONTROL)) {
    if (control.closest(CONTROLS)) continue;
    const rest = document.importNode(control.parentElement ?? control, true);
    for (const one of rest.querySelectorAll(CONTROL)) one.remove();
    if (!rest.textContent?.trim() && !rest.querySelector("svg, img"))
      throw new Error(
        `${control.parentElement?.outerHTML} holds only controls and is not ${CONTROLS}`,
      );
  }
}

/** What says nothing to a reader without a script: the drawings hidden from readers, and the controls, not shown then. */
const UNSAID = `[aria-hidden="true"], ${CONTROL}, script`;

/** The words a page says: its title, then each text of its body. */
function wordsOf(page: Document): string[] {
  const body = page.importNode(page.body, true);
  for (const unsaid of body.querySelectorAll(UNSAID)) unsaid.remove();
  const words = [page.title];
  const texts = page.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) words.push(texts.currentNode.textContent?.trim() ?? "");
  return words.filter(Boolean);
}

/** Refuses `html` unless it says, word for word, what the script drew on the open page. */
function requireSaid(html: string): void {
  const said = wordsOf(new DOMParser().parseFromString(html, "text/html"));
  const drawn = wordsOf(document);
  const parted = [...said, ""].findIndex((text, index) => text !== (drawn[index] ?? ""));
  if (parted < 0) return;
  const at = (texts: string[]) => JSON.stringify(texts[parted] ?? "");
  throw new Error(
    `its script draws ${at(drawn)} where its HTML says ${at(said)}: a box that holds words is marked ${MARK}`,
  );
}
