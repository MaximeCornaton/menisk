// The pages of text of Menisk's site, made from the Markdown of the repository (kit/build/text-pages.ts): which file
// each is made of, how each language writes its numbers, and where the files and the pages are.
import { join } from "node:path";
import { callout } from "../kit/build/passes/callout.ts";
import { facts } from "../kit/build/passes/facts.ts";
import { type Source, type TextPage, textPages, type Ways } from "../kit/build/text-pages.ts";
import { type Read, translations } from "../kit/build/translation.ts";
import { type Kind, SITE_PAGES, type TextKind } from "../pages.ts";
import { BRANCH, SITE, SOURCE } from "../repository.ts";
import { DEFAULT_LANGUAGE, LANGUAGE_CODES, type Language, wordsIn } from "../text/words.ts";

const MANIFEST: Record<TextKind, Source> = { legal: { file: "site/legal.md" } };

export const { textsIn, stampOf } = translations<Language>({
  first: DEFAULT_LANGUAGE,
  codes: LANGUAGE_CODES,
  numbers: {
    en: { group: ",", decimal: "." },
    // A version keeps its stop in French.
    fr: { group: " \u00a0\u202f", decimal: ",." },
  },
});

const pagesIn = textPages({ manifest: MANIFEST, textsIn, passes: [callout, facts] });

const ROOT = join(import.meta.dir, "../..");
const inRepository: Read = (path) => Bun.file(join(ROOT, path)).text();

/** The language folder a page stands in, or none. */
type Folder = Language | "";

/** Every page of text as it stands in a language folder: its links stay in it. */
export function textsOf(folder: Folder, read: Read = inRepository) {
  const language = folder || DEFAULT_LANGUAGE;
  const ways: Ways<TextKind> = {
    read,
    page: (kind) => `./${SITE_PAGES.folderOf(kind, folder)}`,
    file: (path) => `${SOURCE}/blob/${BRANCH}/${path}`,
    site: SITE,
  };
  return pagesIn(language, ways, wordsIn(language).docs);
}

const BUILT = new Map(
  await Promise.all(
    (["", ...LANGUAGE_CODES] as const).map(
      async (folder) => [folder, await textsOf(folder)] as const,
    ),
  ),
);

export const isText = (kind: Kind): kind is TextKind => Object.hasOwn(MANIFEST, kind);

/** A page of text as it stands in a language folder. */
export function textPageOf(kind: TextKind, folder: Folder): TextPage {
  const page = BUILT.get(folder)?.get(kind);
  if (!page) throw new Error(`no page of text is built for "${kind}"`);
  return page;
}
