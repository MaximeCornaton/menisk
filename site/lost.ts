import { drawCube } from "./draw/cube.ts";
import { find, make } from "./kit/dom.ts";
import { ran } from "./kit/script.ts";
import { draw } from "./kit/svg.ts";
import { first } from "./language.ts";
import { lightNow, shine } from "./light.ts";
import { drawGlass, FOOT, levelOf } from "./scene/glass.ts";
import { wordsIn } from "./text/words.ts";

/** The page of an address where nothing is: the glass of the first screen, a cube fallen beside it. */
shine(lightNow());
const language = first();
const { lost } = wordsIn(language);
document.documentElement.lang = language;
document.title = `Menisk: ${lost.title}`;

// Centred on the glass, not on the glass and the cube together: the title stands under the glass.
const svg = draw("svg", { id: "fallen", viewBox: "-136 130 652 290", "aria-hidden": "true" });
const glass = drawGlass(svg, 1);
glass.read(() => "");
glass.pour(levelOf(3), 1);
drawCube("build", { x: 455, y: FOOT - 24, side: 86, turn: 97 }, svg);

const back = make("a.act", lost.back);
back.setAttribute("href", "./");
find("lost").replaceChildren(svg, make("h1", lost.title), make("p", lost.lead), back);
ran();
