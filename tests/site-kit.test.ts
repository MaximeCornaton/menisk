import { describe, expect, test } from "bun:test";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { HUES } from "../site/kit/block.ts";
import { rootOf, rulesOf } from "../site/kit/css.ts";
import { FACE, LETTERS } from "../site/kit/label.ts";
import { DISTANCES, EASES, PLACE, TIMES } from "../site/kit/motion.ts";
import {
  BASE_NAMES,
  DOC_IDS,
  HOME_IDS,
  HOME_NAMES,
  PAGE_IDS,
  requireNames,
} from "../site/kit/names.ts";
import { readSourceTree } from "./source-tree.ts";

// site/kit is the base that Menisk's site and another are built on: it reaches nothing outside itself and names
// nothing of Menisk, and what it asks of a site is listed in one place.

const SITE = join(import.meta.dir, "..", "site");
const KIT = join(SITE, "kit");
const { files, sourceOf } = readSourceTree(KIT, "site/kit", (name) => /\.(ts|css)$/.test(name));
/** What a file of the kit reaches for: an import, a stylesheet's url or import. */
const REACHED = /(?:\bfrom\s+|\bimport\s*\(?\s*)["']([^"']+)["']|\burl\(\s*["']?([^"')]+)/g;
const reachedBy = (source: string): string[] =>
  Array.from(
    source.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(REACHED),
    ([, imported, url = ""]) => imported ?? url,
  );
/** What builds a page may join paths as the repository writes them; it reads by what the site gives it. */
const PATHS = "node:path";
const leaves = (file: string, path: string) =>
  !(file.startsWith("build/") && path === PATHS) &&
  (!path.startsWith(".") || relative(KIT, resolve(KIT, file, "..", path)).startsWith(".."));

const code = files
  .filter(({ name }) => name.endsWith(".ts"))
  .map(({ source }) => source.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, ""))
  .join("\n");
/** Those a page links: a sheet under build/ is what the build draws with, and no page loads it. */
const sheets = files.filter(({ name }) => name.endsWith(".css") && !name.startsWith("build/"));
const cssOf = (names: typeof sheets) => names.map(({ source }) => source).join("\n");

/** The names a stylesheet or code reads with no value of its own to fall back on. */
const readIn = (text: string): string[] =>
  Array.from(text.matchAll(/var\((--[\w-]+)\s*\)/g), ([, name = ""]) => name);

/** The colours a call of `ink` in the kit can name; an argument written another way is reported as it stands. */
function inked(argument: string): string[] {
  if (argument === "hue") return [...HUES];
  const suffix = argument.match(/^`\$\{hue\}([\w-]*)`$/)?.[1];
  if (suffix !== undefined) return HUES.map((hue) => `${hue}${suffix}`);
  const chosen = argument.match(/^(?:[^?]*\?)?\s*"([\w-]+)"(?:\s*:\s*"([\w-]+)")?$/);
  return chosen ? chosen.slice(1).filter(Boolean) : [argument];
}

/** What the code of the kit reads: in its strings, through `ink`, and as the times, easings and distances. */
const readByCode = [
  ...readIn(code),
  ...Array.from(code.matchAll(/\bink\(([^()]*)\)/g), ([, argument = ""]) => inked(argument.trim()))
    .flat()
    .map((name) => `--${name}`),
  ...TIMES,
  ...EASES,
  ...DISTANCES,
];

/** What the kit gives itself: its `:root` rules, what it registers, and what its code writes on an element. */
const given = new Set([
  ...rootOf(cssOf(sheets)).keys(),
  ...Array.from(cssOf(sheets).matchAll(/@property (--[\w-]+)/g), ([, name = ""]) => name),
  ...Array.from(code.matchAll(/setProperty\(\s*"(--[\w-]+)"/g), ([, name = ""]) => name),
  PLACE,
  LETTERS,
  FACE,
]);
const asked = (names: string[]) => [...new Set(names.filter((name) => !given.has(name)))].sort();
const HOME_SHEET = "home.css";

const theme = await Bun.file(join(SITE, "theme.css")).text();

/**
 * The page of another site: a folder of its own, where the package is installed as `menisk`. Links every stylesheet of
 * the kit and imports every module of it.
 */
async function builtElsewhere() {
  const folder = mkdtempSync(join(tmpdir(), "site-kit-"));
  try {
    // The kit and the manifest only: what the kit would reach outside its folder is not there.
    const installed = join(folder, "node_modules", "menisk");
    cpSync(KIT, join(installed, "site", "kit"), { recursive: true });
    cpSync(join(SITE, "..", "package.json"), join(installed, "package.json"));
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
    expect(leaves("dom.ts", "node:path")).toBe(true);
    expect(leaves("build/site.ts", "node:path")).toBe(false);
    expect(leaves("build/site.ts", "node:fs")).toBe(true);
    expect(
      reachedBy(
        'import { a } from "bun"; a { src: url("../x.woff2"); background: url(../logo.svg); }',
      ),
    ).toEqual(["bun", "../x.woff2", "../logo.svg"]);
  });

  test("builds in a page that stands outside site/, fonts and all", async () => {
    expect(await builtElsewhere()).toEqual({ success: true, errors: [] });
  });

  test("names nothing of Menisk", () => {
    expect(files.filter(({ source }) => /menisk/i.test(source)).map(({ name }) => name)).toEqual(
      [],
    );
  });

  test("lists the names base.css and the code ask of a site, and those home.css adds", () => {
    const shared = sheets.filter(({ name }) => name !== HOME_SHEET);
    const base = asked([...readIn(cssOf(shared)), ...readByCode]);
    expect(base).toEqual([...BASE_NAMES].sort());
    const home = asked(readIn(sourceOf(HOME_SHEET))).filter((name) => !base.includes(name));
    expect(home).toEqual([...HOME_NAMES].sort());
  });

  test("reads every colour its code asks by `ink`", () => {
    expect(inked(`\`\${hue}-edge\``)).toEqual(HUES.map((hue) => `${hue}-edge`));
    expect(inked('hue === "yellow" ? "on-yellow" : "on-cube"')).toEqual(["on-yellow", "on-cube"]);
    expect(inked('"glass-3"')).toEqual(["glass-3"]);
    expect(inked("chosen")).toEqual(["chosen"]);
  });

  test("lists every element it reaches for in the HTML of a page", () => {
    const listed = new Set<string>([...PAGE_IDS, ...HOME_IDS, ...DOC_IDS]);
    const reached = [
      ...Array.from(code.matchAll(/\b(?:find|getElementById)\("([\w-]+)"\)/g), ([, id = ""]) => id),
      ...Array.from(cssOf(sheets).matchAll(/#([a-z][\w-]*)(?=[\s.:,{[])/g), ([, id = ""]) => id),
    ];
    expect(reached.filter((id) => !listed.has(id))).toEqual([]);
  });

  test("a site that does not define a name for the whole page is told", () => {
    expect(() => requireNames(theme)).not.toThrow();
    expect(() => requireNames(theme.replace("--paper:", "--ground:"))).toThrow("--paper");
    expect(() => requireNames(`.night { ${theme.replace(":root {", "")} }`)).toThrow("--paper");
  });

  // The rail beside a text is narrow, and a name that keeps to one line there runs over the text.
  test("lets a link of any of its menus take a second line", () => {
    const menus = '<nav id="nav"><a></a></nav><nav id="docs-rail"><a aria-current></a></nav>';
    const keptWhole = (css: string) => {
      const found: string[] = [];
      const reader = new HTMLRewriter();
      for (const { selector, declarations } of rulesOf(css))
        if (declarations.includes("white-space: nowrap"))
          reader.on(selector, {
            element: (one) => void (one.tagName === "a" && found.push(selector)),
          });
      reader.transform(menus);
      return found;
    };
    expect(keptWhole(cssOf(sheets))).toEqual([]);
    expect(keptWhole("nav a { white-space: nowrap; }")).toEqual(["nav a", "nav a"]);
  });

  test("Menisk's pages load every stylesheet of the kit, before Menisk's own", async () => {
    const list = await Bun.file(join(SITE, "styles.css")).text();
    const imports = Array.from(list.matchAll(/@import "\.\/([^"]+)";/g), ([, path = ""]) => path);
    const ofKit = imports.filter((path) => path.startsWith("kit/"));
    expect(ofKit.sort()).toEqual(sheets.map(({ name }) => `kit/${name}`).sort());
    expect(imports.slice(0, ofKit.length).every((path) => path.startsWith("kit/"))).toBe(true);
    for (const shell of ["index.html", "reading.html", "404.html"]) {
      const links = (await Bun.file(join(SITE, shell)).text()).match(/rel="stylesheet"[^>]*/g);
      expect([shell, links]).toEqual([shell, ['rel="stylesheet" href="./styles.css"']]);
    }
  });
});
