// Every page the build of Menisk's site writes, and the shell each is made from.
import { followed } from "../kit/script.ts";
import { SITE } from "../repository.ts";
import { allPages, pageIn, placeOf } from "./head.ts";

/** The page of an address where nothing is: it answers for them all, so it is a page of none, with no head to share. */
const LOST = "404.html";

/** Each page: its file, its address, its shell, and its HTML from that shell as bundled. */
export const PUBLISHED = [
  ...allPages().map(({ kind, language }) => {
    const { file, url } = placeOf(kind, language);
    const from = (shell: string) => pageIn(shell, kind, language).html;
    return { file, url, shell: kind === "home" ? "index.html" : "docs.html", from };
  }),
  { file: LOST, url: `${SITE}${LOST}`, shell: LOST, from: followed },
];
