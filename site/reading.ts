// The script of the pages of text (reading.html), the legal page alone for now: their words are in their HTML.
import { openReading } from "./kit/reading.ts";
import { LANGUAGE } from "./language.ts";
import { showFrame } from "./sections/frame.ts";

openReading(LANGUAGE, (language, ask) => showFrame("legal", language, ask));
