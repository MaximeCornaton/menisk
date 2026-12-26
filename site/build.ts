// Builds the site into site/dist: the page, the page of a missing address, and the page again under /en/ and /fr/,
// so that a link is shared in one language. The docs and the legal page (site/pages.ts) are in the same three places.
// The way is the kit's (kit/build/site.ts); here is what is Menisk's.
import { join } from "node:path";
import frame from "./build/frame.ts";
import { IMAGE, sitemap } from "./build/head.ts";
import { PUBLISHED } from "./build/pages.ts";
import shown from "./build/shown.ts";
import { written } from "./build/written.ts";
import { buildSite } from "./kit/build/site.ts";

await buildSite({
  folder: import.meta.dir,
  out: join(import.meta.dir, "dist"),
  pages: PUBLISHED,
  plugins: [frame, shown],
  written,
  card: IMAGE.file,
  sitemap: sitemap(),
});
