// The script of a page of text, whose words are in its HTML in one language: what stands around them is drawn here. A
// facade for the script of a site: the way to the reader's language, the light, the contents and the end of the script.
import { askContents } from "./contents.ts";
import { followLight } from "./footer.ts";
import type { languagesOf } from "./language.ts";
import { leave, ran } from "./script.ts";

/** What a page of text asks of the languages of a site. */
export type ReadingLanguages<Code extends string> = Pick<
  ReturnType<typeof languagesOf<string, Code>>,
  "first" | "addressIn" | "onReturn"
>;

/**
 * `show` draws what the site puts around the text, in `language`; `ask` is what a change of language does, since the
 * text of another one is another page. A reader whose language is not that of the page goes to theirs, at the same part.
 */
export function openReading<Code extends string>(
  { first, addressIn, onReturn }: ReadingLanguages<Code>,
  show: (language: Code, ask: () => void) => void,
): void {
  const language = first();
  if (language !== document.documentElement.lang) {
    leave(`${addressIn(language)}${location.search}${location.hash}`);
    return;
  }
  // The address is in another language by then, chosen in the footer or come back to: the page is asked again there.
  const ask = () => location.reload();
  followLight();
  show(language, ask);
  onReturn(ask);
  askContents();
  ran();
}
