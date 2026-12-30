import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { attributesOf, textsOf } from "../site/kit/build/elements.ts";
import { buildSite } from "../site/kit/build/site.ts";

// The build of any site (site/kit/build/site.ts), tried on one of two pages made from one shell.

const SHEET = "page.css";
const CARD = "card.png";

let folder = "";
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "menisk-kit-build-"));
  writeFileSync(join(folder, "page.ts"), "document.title;");
  writeFileSync(join(folder, CARD), "");
  writeFileSync(
    join(folder, SHEET),
    'html:not([data-script="ran"]) button { display: none !important; }',
  );
  writeShell("shell.html", SHEET);
});
afterEach(() => rmSync(folder, { recursive: true }));

/** Writes a shell that links `sheet`. */
const writeShell = (name: string, sheet: string) =>
  writeFileSync(
    join(folder, name),
    `<html><head><link rel="stylesheet" href="./${sheet}"><script type="module" src="./page.ts"></script></head><body><p>words</p></body></html>`,
  );
const out = () => join(folder, "dist");
/** Builds the site, whose second page says `more`, from `shell`. */
const build = (more: string, shell = "shell.html") =>
  buildSite({
    folder,
    out: out(),
    pages: [
      {
        file: "index.html",
        url: "https://site.test/",
        shell: "shell.html",
        from: (bundled) => bundled,
      },
      {
        file: "en/index.html",
        url: "https://site.test/en/",
        shell,
        from: (bundled) => bundled.replace("<p>words</p>", more),
      },
    ],
    plugins: [],
    written: async ({ html }) => html,
    card: CARD,
    sitemap: "<urlset/>",
  });

test("publishes the pages it was given and nothing the folder held", async () => {
  mkdirSync(out());
  writeFileSync(join(out(), "stray.html"), "an older page");
  await build("<button>works once the script ran</button>");
  const files = readdirSync(out(), { recursive: true, encoding: "utf8" });
  expect(files.filter((name) => name.endsWith(".html")).sort()).toEqual([
    "en/index.html",
    "index.html",
  ]);
  expect(files).toContain(CARD);
  expect(files).toContain("sitemap.xml");
});

test.each([
  ["a control", "<input>", ""],
  ["a look under the pointer", '<p class="x">copy</p>', ".x:hover { color: red; }"],
])("refuses a page that shows %s its script has not made work", async (_what, more, rule) => {
  writeFileSync(join(folder, SHEET), `body { color: blue; } ${rule}`);
  await expect(build(more)).rejects.toThrow(
    "en/index.html shows 1 things that only its script answers",
  );
});

test("reads a page with the sheets of its own shell only", async () => {
  const other = "other.html";
  writeShell(other, "other.css");
  const control = "<button>copy</button>";
  writeFileSync(join(folder, "other.css"), "body { color: blue; }");
  await expect(build(control, other)).rejects.toThrow("en/index.html shows 1 things");
  const looks = '<p class="x">copy</p>';
  const lit = `${readFileSync(join(folder, SHEET), "utf8")} .x:hover { color: red; }`;
  writeFileSync(join(folder, SHEET), lit);
  await build(looks, other);
  await expect(build(looks)).rejects.toThrow("en/index.html shows 1 things");
});

test("refuses a shell that links a sheet of another server", async () => {
  writeShell("far.html", "far.css");
  const shell = join(folder, "far.html");
  writeFileSync(join(folder, "far.css"), "");
  const far = "https://site.test/far.css";
  writeFileSync(shell, readFileSync(shell, "utf8").replace("./far.css", far));
  await expect(build("<p>more</p>", "far.html")).rejects.toThrow(far);
});

test("reads what each element of a page says, its text whole and what one attribute holds", () => {
  const html = '<p>one <b>two</b></p><p></p><a href="x">a</a><a>b</a>';
  expect(textsOf(html, "p")).toEqual(["one two", ""]);
  expect(attributesOf(html, "a", "href")).toEqual(["x", null]);
});
