import { keep } from "./kept.ts";
import { addressIn, type Language } from "./text/words.ts";

/** The reader's choice of language: kept for the next visit, and said by the address, which can be shared. */
export function settle(language: Language): void {
  keep("language", language);
  const address = addressIn(location.pathname, language) + location.hash;
  if (address !== location.pathname + location.hash)
    history.replaceState(history.state, "", address);
}
