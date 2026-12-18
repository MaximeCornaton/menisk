import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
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
