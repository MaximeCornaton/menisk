// A list of named items, drawn as short facts (docs.css, `.facts`). Any other list stays as it is.
import { named } from "./named.ts";

export const facts = named("ul", (items) => {
  const rows = items.map(({ name, text }) => `<div><dt>${name}</dt><dd>${text}</dd></div>\n`);
  return `<dl class="facts">\n${rows.join("")}</dl>\n`;
});
