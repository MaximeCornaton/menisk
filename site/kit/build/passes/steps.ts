// A numbered list of named items, drawn as steps that follow one another (docs.css, `.steps`), each under the block of
// its number.
import { HUES } from "../../block.ts";
import { named } from "./named.ts";

export const steps = named("ol", (items) => {
  const boxes = items.map(({ name, text }, index) => {
    const hue = HUES[index % HUES.length];
    return `<li><i class="cube ${hue}">${index + 1}</i><h3>${name}</h3><div>${text}</div></li>\n`;
  });
  return `<ol class="steps">\n${boxes.join("")}</ol>\n`;
});
