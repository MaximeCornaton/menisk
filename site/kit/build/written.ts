// The words of a page, written into its HTML as the site is built, for whoever reads it without running it: a crawler,
// a link preview, a reader with no script. The site draws its page as it does for a reader, in a browser in memory, and
// each box the shell or the frame marks `data-written` is copied into the file, whole: its drawings are part of how
// its words are laid out, and a reader with no script sees them as they end. Each page is written in a process of its
// own: the modules of a page keep what they made of the browser they were loaded in, so no two pages share one.
import { replaceOnce } from "../html.ts";
import { draw as drawSvg } from "../svg.ts";

/** The reader the pages are drawn for: one who asks for calm, so that nothing moves and everything stands as it ends,
    whose browser says nothing of itself, and who loads nothing. */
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
 * Opens `html` at `url` for the unknown reader, does `act` with the boxes it marks, then closes. What `act` runs of a
 * page must be loaded by it and not before: that code reads the browser as soon as it is loaded.
 */
export async function inBrowser<Read>(
  browser: Browser,
  html: string,
  url: string,
  act: (boxes: Element[]) => Promise<Read>,
): Promise<Read> {
  browser.register({ url, settings: UNKNOWN_READER });
  let giveBack = () => {};
  try {
    giveBack = refuseMeasures();
    document.write(html);
    return await act([...document.querySelectorAll(`[${MARK}]`)]);
  } finally {
    giveBack();
    await browser.unregister();
  }
}

/**
 * Has `artist`, the program of a site that ends in `writeOne`, write the words of one page, in a process of its own:
 * `html` is the page as built and `url` its address.
 */
export async function writtenApart(artist: string, html: string, url: string): Promise<string> {
  const run = Bun.spawn([process.execPath, artist, url], {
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

/**
 * The whole work of such a process: reads its page, draws it as its script does, which finds out from the address which
 * page it is, and gives it back with its words.
 */
export async function writeOne(browser: Browser, draw: () => Promise<void>): Promise<void> {
  const [url = ""] = Bun.argv.slice(2);
  const html = await Bun.stdin.text();
  const words = await inBrowser(browser, html, url, async (boxes) => {
    await draw();
    return boxes.reduce(written, html);
  });
  await Bun.write(Bun.stdout, words);
}

/** `html` with `box`, as drawn, in place of the empty element that marks it. */
function written(html: string, box: Element): string {
  if (!box.id) throw new Error(`a box marked ${MARK} has no id`);
  const empty = new RegExp(`<${box.localName}\\s[^<>]*\\bid="${box.id}"[^<>]*></${box.localName}>`);
  return replaceOnce(html, empty, box.outerHTML);
}
