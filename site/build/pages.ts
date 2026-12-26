// Every page the build of Menisk's site writes, and the shell each is made from.
import { readingPage } from "../kit/build/reading-page.ts";
import { followed } from "../kit/script.ts";
import { SITE } from "../repository.ts";
import { wordsIn } from "../text/words.ts";
import { allPages, pageIn, placeOf } from "./head.ts";
import { isText, textPageOf } from "./texts.ts";

/** The page of an address where nothing is: it answers for them all, so it is a page of none, with no head to share. */
const LOST = "404.html";

/** Each page: its file, its address, its shell, and its HTML from that shell as bundled. */
export const PUBLISHED = [
  ...allPages().map(({ kind, language }) => {
    const { file, url, spoken } = placeOf(kind, language);
    const text = isText(kind) ? textPageOf(kind, language) : undefined;
    const { docs, links } = wordsIn(spoken);
    // A page of text stands alone: no switch leads from it.
    const around = { links: [], switchName: links.docs, railName: docs.contents };
    const from = (shell: string) =>
      pageIn(text ? readingPage(shell, text, around) : shell, kind, language).html;
    const shell = text ? "reading.html" : kind === "home" ? "index.html" : "docs.html";
    return { file, url, shell, from };
  }),
  { file: LOST, url: `${SITE}${LOST}`, shell: LOST, from: followed },
];
