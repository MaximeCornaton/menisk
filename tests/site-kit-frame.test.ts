import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { framed, framing } from "../site/kit/frame.ts";
import { requireHtml } from "../site/kit/names.ts";
import { pagesOf } from "../site/kit/pages.ts";

// What a site of this family is made of beside its words: where its pages are, and what stands around each.

describe("the pages of a site", () => {
  const { pages, pageAt, homeFrom, pageOf, homePathOf, isWritten } = pagesOf({
    guide: "docs",
    inside: "docs/inside",
  });

  test("are where their folders say, and an address is known by them", () => {
    expect(pages).toEqual(["guide", "inside"]);
    expect([pageAt("/x/", "inside"), homeFrom("guide"), homeFrom("inside")]).toEqual([
      "/x/docs/inside/",
      "../",
      "../../",
    ]);
    expect(["/x/docs/", "/x/docs/inside", "/x/"].map(pageOf)).toEqual([
      "guide",
      "inside",
      undefined,
    ]);
    expect(homePathOf("/x/docs/inside/")).toBe("/x/");
    expect(homePathOf("/x/")).toBe("/x/");
    expect([isWritten("/x/docs/"), isWritten("/x/")]).toEqual([true, false]);
  });
});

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
    const home = framed(shell(""), brand).replace("</body>", '<div id="hero"></div></body>');
    expect(() => requireHtml(home, true)).not.toThrow();
    expect(() => requireHtml(shell(""), true)).toThrow("a.brand");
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
      expect(html).toContain('<nav id="nav"></nav>');
      expect(html).not.toContain("<frame-");
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
