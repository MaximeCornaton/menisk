// Every page the build of Menisk's site writes, and the shell each is made from.
import { type Around, readingPage } from "../kit/build/reading-page.ts";
import { followed } from "../kit/script.ts";
import { DOCS, isDoc, type TextKind } from "../pages.ts";
import { SITE } from "../repository.ts";
import { DEFAULT_LANGUAGE, wordsIn } from "../text/words.ts";
import { allPages, pageIn, placeOf } from "./head.ts";
import { type Folder, isText, onGitHub, textPageOf, wayTo } from "./texts.ts";

/** The page of an address where nothing is: it answers for them all, so it is a page of none, with no head to share. */
const LOST = "404.html";

/** What stands around the text of a page: the switch between the docs, and the way to the file one is made of. A page
    that is no doc stands alone. */
function aroundOf(kind: TextKind, folder: Folder, file: string): Around {
  const { docs, links } = wordsIn(folder || DEFAULT_LANGUAGE);
  const names = { switchName: links.docs, railName: docs.contents };
  if (!isDoc(kind)) return { ...names, links: [] };
  return {
    ...names,
    links: DOCS.map((one) => ({
      name: docs.pages[one],
      href: wayTo(one, folder),
      current: one === kind,
    })),
    edit: { name: docs.edit, href: onGitHub(file) },
  };
}

/** Each page: its file, its address, its shell, and its HTML from that shell as bundled. */
export const PUBLISHED = [
  ...allPages().map(({ kind, language }) => {
    const { file, url } = placeOf(kind, language);
    const finished = (html: string) => pageIn(html, kind, language).html;
    if (!isText(kind)) return { file, url, shell: "index.html", from: finished };
    const text = textPageOf(kind, language);
    const around = aroundOf(kind, language, text.file);
    const from = (shell: string) => finished(readingPage(shell, text, around));
    return { file, url, shell: "reading.html", from };
  }),
  { file: LOST, url: `${SITE}${LOST}`, shell: LOST, from: followed },
];
