import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { outside } from "../site/dom.ts";
import { docsAt, menu } from "../site/menu.ts";
import { simulate } from "../site/simulation.ts";
import { en } from "../site/text/en.ts";
import { addressIn, wordsIn } from "../site/text/words.ts";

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

  // A media query cannot read a custom property: the widths are named once in the theme, and every
  // query of the site must be one of them.
  test("the width of every media query is a breakpoint named in the theme", () => {
    const theme = files.find(({ name }) => name === "theme.css")?.source ?? "";
    const named = [...theme.matchAll(/--bp-[a-z]+:\s*(\d+)px/g)].map((one) => one[1]);
    expect(named.length).toBe(2);
    for (const { name, source } of files.filter(({ name }) => name.endsWith(".css"))) {
      for (const [, width] of source.matchAll(/@media \((?:max|min)-width:\s*(\d+)px\)/g)) {
        expect([name, named]).toEqual([name, expect.arrayContaining([width])]);
      }
    }
  });

  // One stylesheet serves the home and the docs, and a docs section may share the id of a home section
  // (the docs have an "install" too). The rules of a home section therefore live under the home's own
  // root, and the docs page is not under it.
  test("no selector of a home section can match an element of a docs page", () => {
    const css =
      files.find(({ name }) => name === "page.css")?.source.replace(/\/\*[\s\S]*?\*\//g, "") ?? "";
    const page = (name: string) => files.find((file) => file.name === name)?.source ?? "";
    expect(page("index.html")).toMatch(/<body class="home">/);
    expect(page("docs.html")).not.toMatch(/<body[^>]*\bclass=/);
    const leaks: string[] = [];
    for (const [, prelude = ""] of css.matchAll(/([^{}]+)\{/g)) {
      if (prelude.trim().startsWith("@")) continue;
      for (const selector of prelude.split(",").map((one) => one.trim())) {
        if (/#(install|how|memory|hood)\b(?!-)/.test(selector) && !selector.startsWith(".home ")) {
          leaks.push(selector);
        }
      }
    }
    expect(leaks).toEqual([]);
  });

  test("every section has its link, in the order of the page", () => {
    const page = files.find(({ name }) => name === "index.html")?.source ?? "";
    const sections = [...page.matchAll(/<section id="([^"]+)"/g)].map((one) => one[1]);
    expect(Object.keys(en.nav)).toEqual(sections.map(String));
  });

  test("the menu holds only sections; the footer and the install name the docs in both languages", () => {
    for (const language of ["en", "fr"] as const) {
      const words = wordsIn(language);
      expect(menu(words, "").map(({ href }) => href)).toEqual(
        Object.keys(words.nav).map((id) => `#${id}`),
      );
      for (const name of Object.values(words.links)) expect(name).not.toBe("");
      expect(words.install.guide).not.toBe("");
      expect(docsAt("../")).toBe("../docs/");
    }
  });

  test("every change of view goes through site/transition.ts", () => {
    const calling = files.filter(
      ({ name, source }) => name.endsWith(".ts") && source.includes("startViewTransition"),
    );
    expect(calling.map(({ name }) => name)).toEqual(["transition.ts"]);
  });

  test("a change of language is made at once, with no transition of its own", () => {
    const own = (name: string) => files.find((one) => one.name === name)?.source ?? "";
    expect(own("transition.ts")).toContain('INSTANT: readonly Kind[] = ["language"]');
    expect(own("page.css")).not.toContain('data-change="language"');
  });

  test("a link that leaves the site is made in one place, with its arrow and its own tab", () => {
    // The arrow (`external`) and the tab (`target`) are written in site/dom.ts only.
    const marking = files.filter(
      ({ name, source }) => name.endsWith(".ts") && /["'.]external\b|_blank|noopener/.test(source),
    );
    expect(marking.map(({ name }) => name)).toEqual(["dom.ts"]);
    const made = (name: string, href: string) => {
      const attributes = new Map<string, string>();
      const classes = new Set<string>();
      const link = {
        classList: {
          add: (...names: string[]) => {
            for (const one of names) classes.add(one);
          },
        },
        append: () => {},
        setAttribute: (key: string, value: string) => attributes.set(key, value),
      };
      const saved = globalThis.document;
      globalThis.document = { createElement: () => link } as unknown as Document;
      try {
        outside(name, href);
      } finally {
        globalThis.document = saved;
      }
      return { attributes, classes };
    };
    const { attributes, classes } = made("GitHub", "https://github.com/x/y");
    expect(classes.has("external")).toBe(true);
    expect(attributes.get("target")).toBe("_blank");
    expect(attributes.get("rel")).toBe("noopener noreferrer");
  });

  test("an address is the same page in the other language", () => {
    expect(addressIn("/", "fr")).toBe("/fr/");
    expect(addressIn("/fr/", "en")).toBe("/en/");
    expect(addressIn("/menisk/docs/", "fr")).toBe("/menisk/fr/docs/");
    expect(addressIn("/menisk/fr/docs/architecture/", "en")).toBe("/menisk/en/docs/architecture/");
    expect(addressIn("/en/docs", "fr")).toBe("/fr/docs");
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
