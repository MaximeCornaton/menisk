// The pages of text of Menisk's site, made from the Markdown of the repository (kit/build/text-folders.ts): which file
// each is made of, and where the files and the pages are.
import { join } from "node:path";
import { callout } from "../kit/build/passes/callout.ts";
import { facts } from "../kit/build/passes/facts.ts";
import { steps } from "../kit/build/passes/steps.ts";
import { textFolders } from "../kit/build/text-folders.ts";
import { type Kind, SITE_PAGES, TEXTS, type TextKind } from "../pages.ts";
import { onGitHub, SITE } from "../repository.ts";
import { DEFAULT_LANGUAGE, LANGUAGE_CODES, type Language } from "../text/words.ts";

/** The language folder a page stands in, or none. */
export type Folder = Language | "";

/** The way from a page to another in the same language folder. */
export const wayTo = (kind: Kind, folder: Folder) => `./${SITE_PAGES.folderOf(kind, folder)}`;

export const isText = (kind: Kind): kind is TextKind => TEXTS.some((one) => one === kind);

const passes = [callout, facts, steps];
/** A page of text as it stands in a language folder. */
export const textPageOf = await textFolders<TextKind, Language>({
  repository: join(import.meta.dir, "../.."),
  first: DEFAULT_LANGUAGE,
  codes: LANGUAGE_CODES,
  manifest: {
    usage: { file: "docs/usage.md", passes },
    architecture: { file: "docs/architecture.md", passes },
    legal: { file: "site/legal.md", passes },
  },
  page: wayTo,
  file: onGitHub,
  site: SITE,
});
