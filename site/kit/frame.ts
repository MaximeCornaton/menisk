// What stands around every page of a site: the header with the brand and the menu, and the foot with the switches and
// the columns of links. It is written into the HTML as the site is built, so that a page holds it before any script
// runs. A shell keeps its own `<header id="top">` and `<footer id="bottom">` and marks where the inside goes. The
// boxes marked `data-written` hold words: the build writes them too (build/written.ts).
import { escaped } from "./html.ts";
import { homeSaidBy } from "./names.ts";

export interface Brand {
  name: string;
  /** The way to its drawing from a shell of the site. */
  logo: string;
}

/** The side of the drawing of the brand, in the header and in the foot. */
const TOP_LOGO = 34;
const FOOT_LOGO = 28;
const TOP = "<frame-top></frame-top>";
const BOTTOM = "<frame-bottom></frame-bottom>";

/** `shell` with `inside` where `mark` stands, if it does; a shell that marks a place twice is refused. */
function filled(shell: string, mark: string, inside: string): string {
  const [before, after, ...more] = shell.split(mark);
  if (more.length > 0) throw new Error(`the shell holds ${mark} twice`);
  return after === undefined ? shell : `${before}${inside}${after}`;
}

/** A shell with the frame where it is marked. The brand leads where `data-home` of the body says, else here. */
export function framed(shell: string, { name, logo }: Brand): string {
  // Copied from one attribute of the shell to another: it is already written as HTML writes it.
  const home = homeSaidBy(shell) ?? "./";
  const brand = (side: number) =>
    `<a class="brand" href="${home}"><img src="${escaped(logo)}" alt="" width="${side}" height="${side}">${escaped(name)}</a>`;
  const top = `<div class="page">${brand(TOP_LOGO)}<nav id="nav" data-written></nav></div>`;
  const bottom = `<div class="page"><div id="about">${brand(FOOT_LOGO)}<p id="footer" data-written></p><div id="lights" class="options scripted"></div><div id="languages" class="options" data-written></div></div><div id="footer-links" data-written></div></div>`;
  return filled(filled(shell, TOP, top), BOTTOM, bottom);
}

/** What the frame fills of a plugin of Bun. The kit is the page's too, which knows nothing of Bun: a build holds this
 * against Bun's own type, and hands over the way to read a file. */
export interface FramePlugin {
  name: string;
  setup(build: {
    onLoad(
      files: { filter: RegExp },
      load: (file: { path: string }) => Promise<{ contents: string; loader: "html" }>,
    ): void;
  }): void;
}

/** The frame as a plugin of Bun: each HTML file it bundles is framed before its links are followed. */
export const framing = (brand: Brand, textOf: (path: string) => Promise<string>): FramePlugin => ({
  name: "frame",
  setup(build) {
    build.onLoad({ filter: /\.html$/ }, async ({ path }) => ({
      contents: framed(await textOf(path), brand),
      loader: "html",
    }));
  },
});
