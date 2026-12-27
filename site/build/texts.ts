// The pages of text of Menisk's site, made from the Markdown of the repository (kit/build/text-pages.ts): which file
// each is made of, how each language writes its numbers, and where the files and the pages are.
import { join } from "node:path";
import { callout } from "../kit/build/passes/callout.ts";
import { facts } from "../kit/build/passes/facts.ts";
import { steps } from "../kit/build/passes/steps.ts";
import { type Source, type TextPage, textPages, type Ways } from "../kit/build/text-pages.ts";
import { type Read, translations } from "../kit/build/translation.ts";
import { type Kind, SITE_PAGES, TEXTS, type TextKind } from "../pages.ts";
import { BRANCH, SITE, SOURCE } from "../repository.ts";
import { DEFAULT_LANGUAGE, LANGUAGE_CODES, type Language, wordsIn } from "../text/words.ts";

const passes = [callout, facts, steps];
const MANIFEST: Record<TextKind, Source> = {
  usage: { file: "docs/usage.md", passes },
  architecture: { file: "docs/architecture.md", passes },
  legal: { file: "site/legal.md", passes },
};

const { textsIn } = translations<Language>({
  first: DEFAULT_LANGUAGE,
  codes: LANGUAGE_CODES,
  numbers: {
    en: { group: ",", decimal: "." },
    // A version keeps its stop in French.
    fr: { group: " \u00a0\u202f", decimal: ",." },
  },
});

const pagesIn = textPages({ manifest: MANIFEST, textsIn });

const ROOT = join(import.meta.dir, "../..");
const read: Read = (path) => Bun.file(join(ROOT, path)).text();

/** The language folder a page stands in, or none. */
export type Folder = Language | "";

/** The way from a page to another in the same language folder. */
export const wayTo = (kind: Kind, folder: Folder) => `./${SITE_PAGES.folderOf(kind, folder)}`;
/** Where to read and change a file of the repository. */
export const onGitHub = (path: string) => `${SOURCE}/blob/${BRANCH}/${path}`;

/** Every page of text as it stands in a language folder: its links stay in it. */
function textsOf(folder: Folder) {
  const language = folder || DEFAULT_LANGUAGE;
  const ways: Ways<TextKind> = {
    read,
    page: (kind) => wayTo(kind, folder),
    file: onGitHub,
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

export const isText = (kind: Kind): kind is TextKind => TEXTS.some((one) => one === kind);

/** A page of text as it stands in a language folder. */
export function textPageOf(kind: TextKind, folder: Folder): TextPage {
  const page = BUILT.get(folder)?.get(kind);
  if (!page) throw new Error(`no page of text is built for "${kind}"`);
  return page;
}
