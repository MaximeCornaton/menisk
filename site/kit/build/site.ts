// The build of a site: its shells are bundled, each of its pages is made from one of them with its words written into it
// (written.ts), and what is served beside the pages is placed there. A site gives what is its own; the way is the same
// for all.
import { licenceFiles } from "../fonts.ts";
import { scriptOf, type Unwritten } from "./written.ts";

/** A page to publish: its file, from the folder of the site as served, its address, the shell it is made from, and its
    HTML from that shell as bundled. */
export interface Published {
  file: string;
  url: string;
  shell: string;
  from: (shell: string) => string;
}

export interface SiteToBuild {
  /** The folder of the sources, which holds the shells and the card. */
  folder: string;
  /** Where the site is written, in place of all it held. */
  out: string;
  pages: readonly Published[];
  /** What the bundle of the shells needs: the frame, and what the site makes itself. */
  plugins: Bun.BunPlugin[];
  /** Writes the words of a page, in the browser in memory the site gives (`writtenApart`). */
  written: (page: Unwritten) => Promise<string>;
  /** The file of the card its links show. */
  card: string;
  sitemap: string;
}

export async function buildSite(site: SiteToBuild): Promise<void> {
  const { folder, out, pages, plugins, written, card, sitemap } = site;
  const shells = Map.groupBy(pages, ({ shell }) => shell);
  await Bun.$`rm -rf ${out}`;
  await Bun.build({
    entrypoints: Array.from(shells.keys(), (name) => `${folder}/${name}`),
    outdir: out,
    minify: true,
    plugins,
    throw: true,
  });
  for (const [name, made] of shells) {
    // The bundled shell stands where its pages may go.
    const bundled = Bun.file(`${out}/${name}`);
    const shell = await bundled.text();
    await bundled.delete();
    const script = await scriptOf(`${folder}/${name}`);
    // No page waits for another: each is written in a process of its own.
    await Promise.all(
      made.map(async ({ file, url, from }) =>
        Bun.write(`${out}/${file}`, await written({ html: from(shell), url, script })),
      ),
    );
  }
  await Bun.write(`${out}/${card}`, Bun.file(`${folder}/${card}`));
  for (const { name, from } of licenceFiles()) await Bun.write(`${out}/${name}`, Bun.file(from));
  await Bun.write(`${out}/sitemap.xml`, sitemap);
}
