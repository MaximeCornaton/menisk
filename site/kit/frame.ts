// What stands around every page of a site: the header with the brand and the menu, and the foot with the switches and
// the columns of links. It is written into the HTML as the site is built, so that a page holds it before any script
// runs. A shell keeps its own `<header id="top">` and `<footer id="bottom">` and marks where the inside goes.
import { tagsOf } from "./names.ts";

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

/** A shell with the frame where it is marked. The brand leads where `data-home` of the body says, else here. */
export function framed(shell: string, { name, logo }: Brand): string {
  const body = tagsOf(shell).find((tag) => /^<body\s/.test(tag));
  const home = body?.match(/\sdata-home="([^"]*)"/)?.[1] ?? "./";
  const brand = (side: number) =>
    `<a class="brand" href="${home}"><img src="${logo}" alt="" width="${side}" height="${side}">${name}</a>`;
  const top = `<div class="page">${brand(TOP_LOGO)}<nav id="nav"></nav></div>`;
  const bottom = `<div class="page"><div id="about">${brand(FOOT_LOGO)}<p id="footer"></p><div id="lights" class="options"></div><div id="languages" class="options"></div></div><div id="footer-links"></div></div>`;
  return shell.replace(TOP, () => top).replace(BOTTOM, () => bottom);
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
