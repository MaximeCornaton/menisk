// Draws again every page the build wrote into site/dist, as its script does over what it finds there, and prints the
// boxes that came out another way, and what of the page still answered a size before being laid out. A process of its own: the code of a page reads the browser as soon as it is loaded.
import { join } from "node:path";
import { allPages, placeOf } from "../site/build/head.ts";
import { browser, drawPage } from "../site/build/written.ts";
import { inBrowser } from "../site/kit/written.ts";

const changed: string[] = [];
const answered = new Set<string>();
let looked = 0;
for (const { kind, language } of allPages()) {
  const { file, url, spoken } = placeOf(kind, language);
  const served = await Bun.file(join(import.meta.dir, "..", "site", "dist", file)).text();
  await inBrowser(browser, served, url, async (boxes) => {
    for (const measure of [
      () => document.body.clientWidth,
      () => document.body.getBoundingClientRect(),
      () => document.createElementNS("http://www.w3.org/2000/svg", "path").getTotalLength(),
    ])
      try {
        measure();
        answered.add(String(measure));
      } catch {}
    const before = boxes.map((box) => box.outerHTML);
    await drawPage(kind, spoken);
    looked += boxes.length;
    for (const [index, box] of boxes.entries())
      if (box.outerHTML !== before[index]) changed.push(`${file}#${box.id}`);
  });
}
console.log(JSON.stringify({ looked, changed, answered: [...answered] }));
