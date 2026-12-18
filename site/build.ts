// Builds the site into site/dist: the page, the page of a missing address, and the page again under /en/ and /fr/,
// so that a link is shared in one language. The docs become pages under /docs/, in the same three places. Each is the same shell: the page draws its doc from site/text/docs/.
import { rmSync } from "node:fs";
import { join } from "node:path";
import { DOCS, folderOf } from "./build/docs.ts";
import { docIn, type Page } from "./text/docs/index.ts";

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
const LANGUAGES = ["en", "fr"];
/** A page `depth` folders down reaches the files of the site that many steps up. */
const deeper = (html: string, depth: number) => html.replaceAll('="./', `="${"../".repeat(depth)}`);

const home = await Bun.file(join(OUT, "index.html")).text();
for (const language of LANGUAGES)
  await Bun.write(join(OUT, language, "index.html"), deeper(home, 1));

const template = await Bun.file(join(OUT, "docs.html")).text();
rmSync(join(OUT, "docs.html"));
for (const language of ["", ...LANGUAGES]) {
  for (const { id, slug } of DOCS) {
    const own = folderOf({ id, slug, file: "" });
    const folder = join(language, own);
    const page = deeper(template, folder.split("/").length)
      .replace("%%TITLE%%", () => docIn("en", id as Page).title)
      .replace("%%PAGE%%", id)
      // The home page of the language is the folder that holds /docs/.
      .replaceAll("%%HOME%%", "../".repeat(own.split("/").length));
    await Bun.write(join(OUT, folder, "index.html"), page);
  }
}
console.log(built.outputs.map(({ path }) => path.slice(OUT.length + 1)).join("\n"));
