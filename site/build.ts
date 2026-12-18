// Builds the site into site/dist: the page, the page of a missing address, and the page again under /en/ and /fr/,
// so that a link is shared in one language. The docs of the repository become pages under /docs/, in the same three
// places.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { DOCS, type Doc, folderOf, HOME } from "./build/docs.ts";
import { renderDoc } from "./build/markdown.ts";
import { BRANCH, SOURCE } from "./repository.ts";

const OUT = join(import.meta.dir, "dist");
const REPOSITORY = join(import.meta.dir, "..");
rmSync(OUT, { recursive: true, force: true });
const built = await Bun.build({
  entrypoints: ["index.html", "404.html", "docs.html"].map((name) => join(import.meta.dir, name)),
  outdir: OUT,
  minify: true,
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
const exists = (path: string) => existsSync(join(REPOSITORY, path));
const pages = DOCS.map((doc) => ({
  doc,
  ...renderDoc(doc, readFileSync(join(REPOSITORY, doc.file), "utf8"), exists),
}));

/** One page of the docs, as it is served from `folder` (`docs`, `en/docs/architecture`...). */
function pageOf({ doc, title, intro, html, contents }: (typeof pages)[number], language: string) {
  const folder = join(language, folderOf(doc));
  const back = "../".repeat(folderOf(doc).split("/").length);
  const switchTo = (one: Doc) =>
    `<a href="${HOME}${folderOf(one)}/" data-page="${one.id}"${one === doc ? ' aria-current="page"' : ""}></a>`;
  const items = contents.map(
    ({ level, id, html }) => `<li class="level-${level}"><a href="#${id}">${html}</a></li>`,
  );
  const page = deeper(template, folder.split("/").length)
    .replace("%%TITLE%%", () => title)
    .replace("%%SWITCH%%", () => DOCS.map(switchTo).join(""))
    .replace("%%CONTENTS%%", () => items.join(""))
    .replace("%%INTRO%%", () => intro)
    .replace("%%ARTICLE%%", () => html)
    .replace("%%EDIT%%", `${SOURCE}/blob/${BRANCH}/${doc.file}`)
    .replaceAll("%%HOME%%", back);
  return { path: join(OUT, folder, "index.html"), page: page.replaceAll(HOME, back) };
}
const pictures = readdirSync(join(REPOSITORY, "docs")).filter((name) => name.endsWith(".svg"));
for (const language of ["", ...LANGUAGES]) {
  for (const one of pages) {
    const { path, page } = pageOf(one, language);
    await Bun.write(path, page);
  }
  // The pictures the docs show, beside the pages that show them.
  mkdirSync(join(OUT, language, "docs"), { recursive: true });
  for (const name of pictures)
    copyFileSync(join(REPOSITORY, "docs", name), join(OUT, language, "docs", name));
}
console.log(built.outputs.map(({ path }) => path.slice(OUT.length + 1)).join("\n"));
