// Draws again one page the build wrote into site/dist, as its script does over what it finds there, and prints the
// boxes that came out another way, and what of the page still answered a size before being laid out. A process of its
// own for each page: its code reads the browser as soon as it is loaded, and a draw that shared it with the draw of
// another page would agree with a page that the build spoilt the same way.
import { browser, drawPage } from "../site/build/written.ts";
import { inBrowser } from "../site/kit/build/written.ts";

/** The page to draw again: the file the build wrote, and its address. */
const [file = "", url = ""] = Bun.argv.slice(2);
const served = await Bun.file(file).text();
const answered: string[] = [];
const found = await inBrowser(browser, served, url, async (boxes) => {
  for (const measure of [
    () => document.body.clientWidth,
    () => document.body.getBoundingClientRect(),
    () => document.createElementNS("http://www.w3.org/2000/svg", "path").getTotalLength(),
  ])
    try {
      measure();
      answered.push(String(measure));
    } catch {}
  const before = boxes.map((box) => box.outerHTML);
  await drawPage();
  const changed = boxes.filter((box, index) => box.outerHTML !== before[index]);
  return { looked: boxes.length, changed: changed.map((box) => box.id) };
});
console.log(JSON.stringify({ ...found, answered }));
