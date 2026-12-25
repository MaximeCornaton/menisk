// Builds the site into site/dist: the page, the page of a missing address, and the page again under /en/ and /fr/,
// so that a link is shared in one language. The docs and the
// legal page (site/pages.ts) are in the same three places. Each is the same shell, with the words of its page written
// into it (kit/build/written.ts); its script draws them again.
import { rmSync } from "node:fs";
import { join } from "node:path";
import frame from "./build/frame.ts";
import { allPages, IMAGE, pageIn, sitemap } from "./build/head.ts";
import shown from "./build/shown.ts";
import { written } from "./build/written.ts";
import { licenceFiles } from "./kit/fonts.ts";

const OUT = join(import.meta.dir, "dist");
rmSync(OUT, { recursive: true, force: true });
const built = await Bun.build({
  entrypoints: ["index.html", "404.html", "docs.html"].map((name) => join(import.meta.dir, name)),
  outdir: OUT,
  minify: true,
  plugins: [frame, shown],
});
if (!built.success) {
  for (const log of built.logs) console.error(log);
  process.exit(1);
}
const home = await Bun.file(join(OUT, "index.html")).text();
const template = await Bun.file(join(OUT, "docs.html")).text();
rmSync(join(OUT, "docs.html"));
for (const { kind, language } of allPages()) {
  const page = pageIn(kind === "home" ? home : template, kind, language);
  const html = await written(page.html, page.url);
  await Bun.write(join(OUT, page.file), html);
}
await Bun.write(join(OUT, IMAGE.file), Bun.file(join(import.meta.dir, IMAGE.file)));
for (const { name, from } of licenceFiles()) await Bun.write(join(OUT, name), Bun.file(from));
await Bun.write(join(OUT, "sitemap.xml"), sitemap());
console.log(built.outputs.map(({ path }) => path.slice(OUT.length + 1)).join("\n"));
