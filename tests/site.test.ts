import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { DOCS, folderOf, HOME } from "../site/build/docs.ts";
import { renderDoc } from "../site/build/markdown.ts";
import { menu } from "../site/menu.ts";
import { simulate } from "../site/simulation.ts";
import { en } from "../site/text/en.ts";
import { wordsIn } from "../site/text/words.ts";

const ROOT = join(import.meta.dir, "..");
const files = readdirSync(join(ROOT, "site"), { recursive: true, encoding: "utf8" })
  .filter((name) => /\.(ts|css|html)$/.test(name) && !name.startsWith("dist"))
  .map((name) => ({ name, source: readFileSync(join(ROOT, "site", name), "utf8") }));

describe("site", () => {
  test.each(files.filter(({ name }) => name !== "theme.css"))(
    "$name takes its colours from the theme",
    ({ source }) => {
      expect(source.match(/#[0-9a-f]{3,8}\b(?!-)|\b(rgb|hsl|oklch)a?\(/gi) ?? []).toEqual([]);
    },
  );

  // The page shows what the program does because it runs its rules; it depends on nothing else.
  // The build runs on Bun beside the page, it is not part of it.
  test.each(files.filter(({ name }) => name !== "build.ts" && !name.startsWith("build/")))(
    "$name imports only the site and the domain",
    ({ name, source }) => {
      for (const [, target = ""] of source.matchAll(/\bfrom "([^"]+)"/g)) {
        const path = normalize(join("site", dirname(name), target));
        expect(target.startsWith(".") && /^(site|src\/domain)\//.test(path)).toBe(true);
      }
    },
  );

  test("every section has its link, in the order of the page", () => {
    const page = files.find(({ name }) => name === "index.html")?.source ?? "";
    const sections = [...page.matchAll(/<section id="([^"]+)"/g)].map((one) => one[1]);
    expect(Object.keys(en.nav)).toEqual(sections.map(String));
  });

  test("the menu names the docs in both languages, between the sections and the call to act", () => {
    for (const language of ["en", "fr"] as const) {
      const entries = menu(wordsIn(language), "../");
      const names = entries.map(({ name }) => name);
      expect(names.at(-2)).toBe(wordsIn(language).docs.nav);
      expect(wordsIn(language).docs.nav).not.toBe("");
      expect(entries.at(-2)?.href).toBe("../docs/");
      expect(names.at(-1)).toBe(wordsIn(language).nav.install);
    }
  });

  const exists = (path: string) => existsSync(join(ROOT, path));
  const read = (file: string) => readFileSync(join(ROOT, file), "utf8");

  test("every file of docs/ is a page, and each page has its words", () => {
    const written = readdirSync(join(ROOT, "docs")).filter((name) => name.endsWith(".md"));
    expect(DOCS.map(({ file }) => file.replace("docs/", "")).sort()).toEqual(written.sort());
    expect(Object.keys(en.docs.pages)).toEqual(DOCS.map(({ id }) => id));
    expect(Object.keys(wordsIn("fr").docs.pages)).toEqual(DOCS.map(({ id }) => id));
  });

  test.each(DOCS)("$file is rendered, with a title, contents and anchors", (doc) => {
    const { title, html, contents } = renderDoc(doc, read(doc.file), exists);
    expect(title).not.toBe("");
    expect(contents.length).toBeGreaterThan(0);
    for (const { id } of contents) expect(html).toContain(`href="#${id}"`);
  });

  test.each(DOCS)("the links of $file resolve", (doc) => {
    const { html } = renderDoc(doc, read(doc.file), exists);
    const ids = new Set([...html.matchAll(/ id="([^"]+)"/g)].map((one) => one[1]));
    for (const [, href = ""] of html.matchAll(/<a [^>]*href="([^"]+)"/g)) {
      if (href.startsWith("#")) expect(ids.has(href.slice(1))).toBe(true);
      else if (href.startsWith(HOME)) {
        const [path = "", hash] = href.slice(HOME.length).split("#");
        const target = DOCS.find((one) => `${folderOf(one)}/` === path);
        expect(target).toBeDefined();
        if (target && hash) {
          const there = renderDoc(target, read(target.file), exists).html;
          expect(there).toContain(` id="${hash}"`);
        }
      } else
        expect(href).toMatch(/^https:\/\/github\.com\/MaximeCornaton\/menisk\/(blob|tree)\/main\//);
    }
  });

  test("a link to a doc that does not exist fails the build", () => {
    const [doc] = DOCS;
    if (!doc) throw new Error("no docs");
    expect(() => renderDoc(doc, "# T\n\n[x](missing.md)", exists)).toThrow("missing.md");
    expect(() => renderDoc(doc, "# T\n\n[x](../../outside.md)", exists)).toThrow();
  });

  test("its agents stay within the machine, and each of them gets its turn", () => {
    const { agents, capacity, advance } = simulate({ memory: 16, cores: 10 });
    const ran = new Set<string>();
    for (let second = 0; second < 3600; second++) {
      advance(1);
      const running = agents.filter(({ state }) => state === "running");
      const used = running.reduce((sum, { job }) => sum + job.cost, 0);
      expect(used).toBeLessThanOrEqual(capacity.large.memory);
      for (const { folder, job } of running) ran.add(`${folder} ${job.command}`);
    }
    expect(ran.size).toBe(10);
  });
});
