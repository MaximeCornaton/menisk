import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { en } from "../site/text/en.ts";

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
  test.each(files)("$name imports only the site and the domain", ({ name, source }) => {
    for (const [, target = ""] of source.matchAll(/\bfrom "([^"]+)"/g)) {
      const path = normalize(join("site", dirname(name), target));
      expect(target.startsWith(".") && /^(site|src\/domain)\//.test(path)).toBe(true);
    }
  });

  test("every section has its link, in the order of the page", () => {
    const page = files.find(({ name }) => name === "index.html")?.source ?? "";
    const sections = [...page.matchAll(/<section id="([^"]+)"/g)].map((one) => one[1]);
    expect(Object.keys(en.nav)).toEqual(sections.map(String));
  });
});
