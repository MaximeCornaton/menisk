// Builds the site into site/dist: the page, the page of a missing address, and the page again under /en/ and /fr/,
// so that a link is shared in one language.
import { rmSync } from "node:fs";
import { join } from "node:path";

const OUT = join(import.meta.dir, "dist");
rmSync(OUT, { recursive: true, force: true });
const built = await Bun.build({
  entrypoints: [join(import.meta.dir, "index.html"), join(import.meta.dir, "404.html")],
  outdir: OUT,
  minify: true,
});
if (!built.success) {
  for (const log of built.logs) console.error(log);
  process.exit(1);
}
// One folder down: the files of the page are one step up.
const page = (await Bun.file(join(OUT, "index.html")).text()).replaceAll('="./', '="../');
for (const language of ["en", "fr"]) await Bun.write(join(OUT, language, "index.html"), page);
console.log(built.outputs.map(({ path }) => path.slice(OUT.length + 1)).join("\n"));
