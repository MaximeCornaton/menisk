// Builds the site into site/dist: the page, the page of a missing address, and the page again under /en/ and /fr/,
// so that a link is shared in one language. The docs and the
// legal page (site/pages.ts) are in the same three places. Each is the same shell: the page draws its text from
// site/text/docs/.
import { rmSync } from "node:fs";
import { join } from "node:path";
import { version } from "../package.json";
import { allPages, IMAGE, pageIn, robots, sitemap } from "./build/head.ts";
import { homeFrom } from "./pages.ts";

const OUT = join(import.meta.dir, "dist");
rmSync(OUT, { recursive: true, force: true });
const built = await Bun.build({
  entrypoints: ["index.html", "404.html", "docs.html"].map((name) => join(import.meta.dir, name)),
  outdir: OUT,
  minify: true,
  // The version the site shows is the one of the program.
  define: {
    MENISK_VERSION: JSON.stringify(version),
  },
});
if (!built.success) {
  for (const log of built.logs) console.error(log);
  process.exit(1);
}
const home = await Bun.file(join(OUT, "index.html")).text();
const template = await Bun.file(join(OUT, "docs.html")).text();
rmSync(join(OUT, "docs.html"));
for (const { kind, language } of allPages()) {
  const { file, html } = pageIn(kind === "home" ? home : template, kind, language);
  await Bun.write(
    join(OUT, file),
    kind === "home"
      ? html
      : // The home page of the language is the folder that holds the page's own.
        html.replace("%%PAGE%%", kind).replaceAll("%%HOME%%", homeFrom(kind)),
  );
}
await Bun.write(join(OUT, IMAGE.file), Bun.file(join(import.meta.dir, IMAGE.file)));
await Bun.write(join(OUT, "robots.txt"), robots());
await Bun.write(join(OUT, "sitemap.xml"), sitemap());
console.log(built.outputs.map(({ path }) => path.slice(OUT.length + 1)).join("\n"));
