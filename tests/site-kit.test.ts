import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { rulesOf } from "../site/kit/css.ts";
import { heads, paperOf } from "../site/kit/head.ts";
import { languagesOf } from "../site/kit/language.ts";
import { namesAsked, namesMissing } from "../site/kit/names.ts";
import { readSourceTree } from "./source-tree.ts";

// site/kit is the base that Menisk's site and another are built on: it reaches nothing outside itself and names
// nothing of Menisk, and what it asks of a site is listed in one place.

const SITE = join(import.meta.dir, "..", "site");
const KIT = join(SITE, "kit");
const { files, sourceOf } = readSourceTree(KIT, "site/kit", (name) => /\.(ts|css)$/.test(name));
/** What a file of the kit reaches for: an import, a stylesheet's url or import. */
const REACHED = /(?:\bfrom\s+|\bimport\s*\(?\s*|\burl\(\s*)["']([^"']+)["']/g;
const reachedBy = (source: string): string[] =>
  Array.from(source.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(REACHED), ([, path = ""]) => path);
const leaves = (file: string, path: string) =>
  !path.startsWith(".") || relative(KIT, resolve(KIT, file, "..", path)).startsWith("..");

/** The properties that code of the kit writes on an element, never a value of a site. */
const writtenByCode = files
  .filter(({ name }) => name.endsWith(".ts"))
  .flatMap(({ source }) =>
    Array.from(source.matchAll(/["'`](--[a-z-]+)["'`:]/g), ([, one]) => one),
  );
const sheets = files.filter(({ name }) => name.endsWith(".css"));
const css = sheets.map(({ source }) => source).join("\n");
const declared = new Set(
  rulesOf(css)
    .flatMap(({ declarations }) => declarations)
    .flatMap((one) => (one.startsWith("--") ? [one.slice(0, one.indexOf(":"))] : [])),
);
/** The names the kit reads with no value of its own to fall back on. */
const read = Array.from(css.matchAll(/var\((--[a-z0-9-]+)\s*\)/g), ([, name = ""]) => name);

const theme = await Bun.file(join(SITE, "theme.css")).text();
const base = sourceOf("base.css");

/**
 * The page of another site: a folder of its own, where the package is installed as `menisk`. Links every stylesheet of
 * the kit and imports every module of it.
 */
async function builtElsewhere() {
  const folder = mkdtempSync(join(tmpdir(), "site-kit-"));
  try {
    mkdirSync(join(folder, "node_modules"));
    symlinkSync(join(import.meta.dir, ".."), join(folder, "node_modules", "menisk"));
    const links = sheets.map(
      ({ name }) => `<link rel="stylesheet" href="./node_modules/menisk/site/kit/${name}">`,
    );
    const modules = files.filter(({ name }) => name.endsWith(".ts"));
    const imports = modules.map(
      ({ name }, index) => `import * as kit${index} from "menisk/site/kit/${name}";`,
    );
    const used = `console.log(${modules.map((_, index) => `kit${index}`).join(", ")});`;
    await Bun.write(join(folder, "main.ts"), [...imports, used].join("\n"));
    const page = join(folder, "index.html");
    await Bun.write(page, `${links.join("")}<script type="module" src="./main.ts"></script>`);
    const { success, logs } = await Bun.build({
      entrypoints: [page],
      outdir: join(folder, "dist"),
      throw: false,
    });
    // Bun warns of the at-rules of the changes of page, which it keeps: only what stops the build counts.
    return { success, errors: logs.filter(({ level }) => level === "error").map(String) };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

describe("the kit of a site", () => {
  test("reaches nothing outside itself", () => {
    const strays = files.flatMap(({ name, source }) =>
      reachedBy(source)
        .filter((path) => leaves(name, path))
        .map((path) => `${name}: ${path}`),
    );
    expect(strays).toEqual([]);
    expect(leaves("dom.ts", "../text/words.ts")).toBe(true);
    expect(leaves("dom.ts", "./motion.ts")).toBe(false);
    expect(reachedBy('import { a } from "bun"; @font-face { src: url("../x.woff2"); }')).toEqual([
      "bun",
      "../x.woff2",
    ]);
  });

  test("builds in a page that stands outside site/, fonts and all", async () => {
    expect(await builtElsewhere()).toEqual({ success: true, errors: [] });
  });

  test("names nothing of Menisk", () => {
    expect(files.filter(({ source }) => /menisk/i.test(source)).map(({ name }) => name)).toEqual(
      [],
    );
  });

  test("asks a site for every name it reads and does not give, and for no other", () => {
    const given = new Set([...declared, ...writtenByCode]);
    const wanted = [...new Set(read.filter((name) => !given.has(name)))];
    expect(namesAsked(base).sort()).toEqual(wanted.sort());
  });

  test("finds every name it asks in Menisk's theme", () => {
    expect(namesAsked(base).length).toBeGreaterThan(0);
    expect(namesMissing(base, theme)).toEqual([]);
  });

  test("a site that does not define a name for the whole page is told", () => {
    const asked = "/* Names:\n     --ink   the text\n     --paper the ground\n*/";
    const lacking = ":root { --ink: #000; } .night { --paper: #111; }";
    expect(namesMissing(asked, lacking)).toEqual(["--paper"]);
  });
});

// Another site: other languages, one page more, no store of its own to read.
describe("what a site gives the kit", () => {
  const paper = { light: "#fff", dark: "#000" };
  const site = heads<"home" | "guide", "de" | "en">({
    address: "https://example.org/x/",
    name: "X",
    image: { file: "card.png", width: 2, height: 1 },
    languages: ["de", "en"],
    locales: { de: "de_DE", en: "en_GB" },
    defaultLanguage: "de",
    paper,
    kinds: ["home", "guide"],
    pathOf: (kind) => (kind === "home" ? "" : "help/guide/"),
    textOf: (kind, language) => ({
      title: `${kind} "${language}"`,
      description: "d",
      imageAlt: "a",
    }),
    about: () => undefined,
  });
  const shell = '<html lang="de"><title>t</title><link href="./a.css">';

  test("writes each page in its language folder, with its way back to the files", () => {
    const inFolder = site.pageIn(shell, "guide", "en");
    expect(inFolder.file).toBe("en/help/guide/index.html");
    expect(inFolder.html).toStartWith('<html lang="en"><title>guide &quot;en&quot;</title>');
    expect(inFolder.html).toContain('<link href="../../../a.css">');
    expect(inFolder.html).not.toContain("ld+json");
    expect(site.pageIn(shell, "home", "").file).toBe("index.html");
    expect(site.pageIn(shell, "home", "").html).toContain('<link href="./a.css">');
    expect(site.allPages()).toHaveLength(6);
    expect(site.sitemap()).toContain("<loc>https://example.org/x/en/help/guide/</loc>");
    expect(site.robots()).toContain("Sitemap: https://example.org/x/sitemap.xml");
  });

  test("reads the colours of the page as a browser reads them", () => {
    const sheet = (value: string) => `:root { --hue: 250; --ground: ${value}; }`;
    expect(paperOf(sheet("light-dark(#fff, oklch(0.19 0.045 var(--hue)))"), "--ground")).toEqual({
      light: "#fff",
      dark: "oklch(0.19 0.045 250)",
    });
    expect(paperOf(sheet("light-dark(rgb(0, 0, 0), #000)"), "--ground").light).toBe("rgb(0, 0, 0)");
    for (const wrong of ["#fff", "light-dark(#fff)", "light-dark(#fff, var(--gone))"])
      expect(() => paperOf(sheet(wrong), "--ground")).toThrow();
    expect(() => paperOf(sheet("#fff"), "--paper")).toThrow("--paper");
  });

  test("says the language of an address, and changes it", () => {
    const { languageOf, addressIn } = languagesOf<"de" | "en">({
      codes: ["de", "en"],
      defaultLanguage: "de",
      store: { kept: () => null, keep: () => {} },
      homeOf: (path) => path.replace(/help\/guide\/$/, ""),
    });
    expect(languageOf("/x/en/help/guide/")).toBe("en");
    expect(languageOf("/x/help/guide/")).toBeUndefined();
    expect(addressIn("/x/en/help/guide/", "de")).toBe("/x/de/help/guide/");
    expect(addressIn("/x/", "en")).toBe("/x/en/");
  });
});
