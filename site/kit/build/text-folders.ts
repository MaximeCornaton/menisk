// The pages of text of a site as they stand in each of its language folders: a facade over the engine
// (translation.ts, text-pages.ts) and what it asks of a language (spoken.ts). A site says what is its own.
import { join } from "node:path";
import { NUMBERS, type Spoken, TONE_NAMES } from "./spoken.ts";
import { type Source, type TextPage, textPages } from "./text-pages.ts";
import { type Read, translations } from "./translation.ts";

export interface TextFolders<Kind extends string, Code extends Spoken> {
  /** Where the files of the repository are. */
  repository: string;
  /** The language of the files the others translate: the one spoken at the root of the site. */
  first: Code;
  codes: readonly Code[];
  manifest: Record<Kind, Source>;
  /** The way to a page from another in the same language folder, or at the root. */
  page(kind: Kind, folder: Code | ""): string;
  /** Where to read a file of the repository. */
  file(path: string): string;
  /** Where the site is served. */
  site: string;
}

/** Builds every page of text once, and gives what finds one by its kind and its folder. */
export async function textFolders<Kind extends string, Code extends Spoken>({
  repository,
  first,
  codes,
  manifest,
  page,
  file,
  site,
}: TextFolders<Kind, Code>): Promise<(kind: Kind, folder: Code | "") => TextPage> {
  const read: Read = (path) => Bun.file(join(repository, path)).text();
  const { textsIn } = translations<Code>({ first, codes, numbers: NUMBERS });
  const pagesIn = textPages({ manifest, textsIn });
  const folders: readonly (Code | "")[] = ["", ...codes];
  const built = new Map(
    await Promise.all(
      folders.map(async (folder) => {
        const language = folder || first;
        const ways = { read, page: (kind: Kind) => page(kind, folder), file, site };
        return [folder, await pagesIn(language, ways, { tones: TONE_NAMES[language] })] as const;
      }),
    ),
  );
  return (kind, folder) => {
    const found = built.get(folder)?.get(kind);
    if (!found) throw new Error(`no page of text is built for "${kind}" in "${folder}"`);
    return found;
  };
}
