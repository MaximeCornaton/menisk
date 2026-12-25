// Builds the site into site/dist: the page, the page of a missing address, and the page again under /en/ and /fr/,
// so that a link is shared in one language. The docs and the legal page (site/pages.ts) are in the same three places.
// Each is made from a shell, with the words of its page written into it (kit/build/written.ts); its script draws them
// again.
import { rmSync } from "node:fs";
import { join } from "node:path";
import frame from "./build/frame.ts";
import { IMAGE, sitemap } from "./build/head.ts";
import { PUBLISHED } from "./build/pages.ts";
import shown from "./build/shown.ts";
import { written } from "./build/written.ts";
import { scriptOf } from "./kit/build/written.ts";
import { licenceFiles } from "./kit/fonts.ts";

const OUT = join(import.meta.dir, "dist");
const SHELLS = new Set(PUBLISHED.map(({ shell }) => shell));
rmSync(OUT, { recursive: true, force: true });
const built = await Bun.build({
  entrypoints: [...SHELLS].map((name) => join(import.meta.dir, name)),
  outdir: OUT,
  minify: true,
  plugins: [frame, shown],
});
if (!built.success) {
  for (const log of built.logs) console.error(log);
  process.exit(1);
}
for (const name of SHELLS) {
  // The bundled shell stands where its pages may go.
  const bundled = join(OUT, name);
  const shell = await Bun.file(bundled).text();
  rmSync(bundled);
  const script = await scriptOf(join(import.meta.dir, name));
  for (const { file, url, from } of PUBLISHED.filter((page) => page.shell === name))
    await Bun.write(join(OUT, file), await written({ html: from(shell), url, script }));
}
await Bun.write(join(OUT, IMAGE.file), Bun.file(join(import.meta.dir, IMAGE.file)));
for (const { name, from } of licenceFiles()) await Bun.write(join(OUT, name), Bun.file(from));
await Bun.write(join(OUT, "sitemap.xml"), sitemap());
console.log(built.outputs.map(({ path }) => path.slice(OUT.length + 1)).join("\n"));
