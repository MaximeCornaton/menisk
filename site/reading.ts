// The script of the pages of text (reading.html): their words are in their HTML, what stands around them is drawn here.
import { openReading } from "./kit/reading.ts";
import { carry } from "./kit/transition.ts";
import { LANGUAGE } from "./language.ts";
import { isDoc, textOf } from "./pages.ts";
import { drawCrest } from "./sections/crest.ts";
import { showFrame } from "./sections/frame.ts";

const page = textOf(document.body);
openReading(LANGUAGE, (language, ask) => {
  if (isDoc(page)) drawCrest();
  showFrame(page, language, ask);
});
carry("docs-band");
carry("docs-crest");
