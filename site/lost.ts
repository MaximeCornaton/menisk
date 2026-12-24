import { drawCube } from "./draw/cube.ts";
import { find } from "./kit/dom.ts";
import { lightNow, shine } from "./light.ts";
import { drawGlass, FOOT, levelOf } from "./scene/glass.ts";
import { firstLanguage, wordsIn } from "./text/words.ts";

/** The page of an address where nothing is: the glass of the first screen, a cube fallen beside it. */
shine(lightNow());
const { lost } = wordsIn(firstLanguage());
document.documentElement.lang = firstLanguage();
document.title = `Menisk: ${lost.title}`;
find("lost-title").textContent = lost.title;
find("lost-lead").textContent = lost.lead;
find("lost-back").textContent = lost.back;

const svg = find("fallen");
const glass = drawGlass(svg, 1);
glass.read(() => "");
glass.pour(levelOf(3), 1);
drawCube("build", { x: 455, y: FOOT - 24, side: 86, turn: 97 }, svg);
