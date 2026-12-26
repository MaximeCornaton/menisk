import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { framed, framing } from "../site/kit/frame.ts";
import { HOME_IDS, requireHtml } from "../site/kit/names.ts";

// What stands around each page of a site of this family.

describe("the frame of a page", () => {
  const brand = { name: "other", logo: "./mark.svg" };
  const shell = (marks: string) =>
    `<!doctype html><html><body${marks}><header id="top"><frame-top></frame-top></header><footer id="bottom"><frame-bottom></frame-bottom></footer></body></html>`;

  test("holds what the kit reaches for, and its brand leads home", () => {
    const doc = framed(shell(' data-home="../"'), brand);
    expect(doc.match(/<a class="brand" href="..\/"><img src="..?\/mark.svg"/g)).toHaveLength(2);
    expect(framed(shell(""), brand)).toContain('<a class="brand" href="./">');
    // The way home is the body's, not what a comment says of one.
    const noted = `<!-- <body data-home="../old/"> -->${shell(' data-home="../"')}`;
    expect(framed(noted, brand)).not.toContain('href="../old/"');
    const places = HOME_IDS.map((id) => `<div id="${id}"></div>`).join("");
    const home = framed(shell(""), brand).replace("</body>", `${places}</body>`);
    expect(() => requireHtml(home, true)).not.toThrow();
    expect(() => requireHtml(shell(""), true)).toThrow("a.brand");
  });

  test("writes what the site says of itself so that it stands in HTML as it is", () => {
    const doc = framed(shell(""), { name: "A & <B>", logo: './a"b.svg' });
    expect(doc).toContain('<img src="./a&quot;b.svg"');
    expect(doc).toContain(">A &amp; &lt;B></a>");
  });

  test("refuses a shell that marks a place twice", () => {
    for (const mark of ["<frame-top></frame-top>", "<frame-bottom></frame-bottom>"])
      expect(() => framed(`${shell("")}${mark}`, brand)).toThrow(`holds ${mark} twice`);
  });

  test("is written into the HTML a build makes, its drawing carried with the files", async () => {
    const folder = mkdtempSync(join(tmpdir(), "site-frame-"));
    try {
      await Bun.write(join(folder, "mark.svg"), '<svg xmlns="http://www.w3.org/2000/svg"/>');
      await Bun.write(join(folder, "index.html"), shell(""));
      const { success } = await Bun.build({
        entrypoints: [join(folder, "index.html")],
        outdir: join(folder, "dist"),
        plugins: [framing(brand, (path) => Bun.file(path).text())],
      });
      expect(success).toBe(true);
      const html = readFileSync(join(folder, "dist", "index.html"), "utf8");
      expect(html).toMatch(/<img src="\.\/mark-\w+\.svg"/);
      expect(html).toContain('<nav id="nav" data-written></nav>');
      expect(html).not.toContain("<frame-");
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});

// `bun run site` has only what bunfig.toml lists: a plugin that the build alone had would be missing there.
test("the home page bundles with the plugins of the server of the site, and no other", async () => {
  const root = join(import.meta.dir, "..");
  const { default: config } = await import("../bunfig.toml");
  const served: string[] = config.serve.static.plugins;
  const plugins = await Promise.all(
    served.map(async (one) => (await import(join(root, one))).default),
  );
  const folder = mkdtempSync(join(tmpdir(), "site-served-"));
  try {
    const { success } = await Bun.build({
      entrypoints: [join(root, "site", "index.html")],
      outdir: folder,
      plugins,
    });
    expect(success).toBe(true);
    expect(readFileSync(join(folder, "index.html"), "utf8")).not.toContain("<frame-");
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
