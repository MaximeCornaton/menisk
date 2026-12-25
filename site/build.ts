// Builds the site into site/dist: the page, the page of a missing address, and the page again under /en/ and /fr/,
// so that a link is shared in one language. The docs and the legal page (site/pages.ts) are in the same three places.
// Each is made from a shell, with the words of its page written into it (kit/build/written.ts); its script draws them
// again.
import { rmSync } from "node:fs";
import { join } from "node:path";
import frame from "./build/frame.ts";
import { allPages, IMAGE, pageIn, sitemap } from "./build/head.ts";
import shown from "./build/shown.ts";
import { written } from "./build/written.ts";
import { scriptOf } from "./kit/build/written.ts";
import { licenceFiles } from "./kit/fonts.ts";
import { followed } from "./kit/script.ts";
import { SITE } from "./repository.ts";

const OUT = join(import.meta.dir, "dist");
/** The shells: of the home page, of an address where nothing is, and of every other page. */
const HOME = "index.html";
const LOST = "404.html";
const GUIDE = "docs.html";
rmSync(OUT, { recursive: true, force: true });
const built = await Bun.build({
  entrypoints: [HOME, LOST, GUIDE].map((name) => join(import.meta.dir, name)),
  outdir: OUT,
  minify: true,
  plugins: [frame, shown],
});
if (!built.success) {
  for (const log of built.logs) console.error(log);
  process.exit(1);
}
/** A shell as bundled, and the script it runs. */
async function shellOf(name: string) {
  const html = await Bun.file(join(OUT, name)).text();
  return { html, script: await scriptOf(join(import.meta.dir, name)) };
}
const home = await shellOf(HOME);
const guide = await shellOf(GUIDE);
const lost = await shellOf(LOST);
rmSync(join(OUT, GUIDE));
for (const { kind, language } of allPages()) {
  const shell = kind === "home" ? home : guide;
  const { file, html, url } = pageIn(shell.html, kind, language);
  await Bun.write(join(OUT, file), await written({ html, url, script: shell.script }));
}
// It answers for every address that leads nowhere: it is a page of none, with no head to share.
const nowhere = { html: followed(lost.html), url: `${SITE}${LOST}`, script: lost.script };
await Bun.write(join(OUT, LOST), await written(nowhere));
await Bun.write(join(OUT, IMAGE.file), Bun.file(join(import.meta.dir, IMAGE.file)));
for (const { name, from } of licenceFiles()) await Bun.write(join(OUT, name), Bun.file(from));
await Bun.write(join(OUT, "sitemap.xml"), sitemap());
console.log(built.outputs.map(({ path }) => path.slice(OUT.length + 1)).join("\n"));
