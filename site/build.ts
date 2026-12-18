// Builds the site into site/dist: the page, the page of a missing address, and the page again under /en/ and /fr/,
// so that a link is shared in one language. The docs become pages under /docs/, in the same three places. Each is the same shell: the page draws its doc from site/text/docs/.
import { rmSync } from "node:fs";
import { join } from "node:path";
import { DOCS, folderOf } from "./build/docs.ts";
import { headOf, IMAGE, type Kind, LANGUAGES, paperOf, robots, sitemap } from "./build/head.ts";
import type { Page } from "./text/docs/index.ts";
import type { Language } from "./text/words.ts";

const OUT = join(import.meta.dir, "dist");
rmSync(OUT, { recursive: true, force: true });
const built = await Bun.build({
  entrypoints: ["index.html", "404.html", "docs.html"].map((name) => join(import.meta.dir, name)),
  outdir: OUT,
  minify: true,
  // The version the site shows is the one of the program, read once here.
  define: {
    MENISK_VERSION: JSON.stringify(
      (await Bun.file(join(import.meta.dir, "..", "package.json")).json()).version,
    ),
  },
});
if (!built.success) {
  for (const log of built.logs) console.error(log);
  process.exit(1);
}
/** A page `depth` folders down reaches the files of the site that many steps up. */
const deeper = (html: string, depth: number) => html.replaceAll('="./', `="${"../".repeat(depth)}`);

const paper = paperOf(await Bun.file(join(import.meta.dir, "theme.css")).text());
/** The `<title>` of a page becomes the head a crawler and a link preview read, in the language of its folder. */
const withHead = (html: string, kind: Kind, language: Language | "") =>
  html
    .replace(/<title>[^<]*<\/title>/, () => headOf(kind, language, paper))
    .replace('<html lang="en">', `<html lang="${language || "en"}">`);

const home = await Bun.file(join(OUT, "index.html")).text();
await Bun.write(join(OUT, "index.html"), withHead(home, "home", ""));
for (const language of LANGUAGES)
  await Bun.write(join(OUT, language, "index.html"), deeper(withHead(home, "home", language), 1));

const template = await Bun.file(join(OUT, "docs.html")).text();
rmSync(join(OUT, "docs.html"));
for (const language of ["", ...LANGUAGES] as const) {
  for (const { id, slug } of DOCS) {
    const own = folderOf({ id, slug, file: "" });
    const folder = join(language, own);
    const page = deeper(withHead(template, id as Page, language), folder.split("/").length)
      .replace("%%PAGE%%", id)
      // The home page of the language is the folder that holds /docs/.
      .replaceAll("%%HOME%%", "../".repeat(own.split("/").length));
    await Bun.write(join(OUT, folder, "index.html"), page);
  }
}
await Bun.write(join(OUT, IMAGE.file), Bun.file(join(import.meta.dir, IMAGE.file)));
await Bun.write(join(OUT, "robots.txt"), robots());
await Bun.write(join(OUT, "sitemap.xml"), sitemap());
console.log(built.outputs.map(({ path }) => path.slice(OUT.length + 1)).join("\n"));
