import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PAGES } from "../site/pages.ts";
import { docIn } from "../site/text/docs/index.ts";
import type { Block } from "../site/text/docs/types.ts";
import { LANGUAGE_CODES, type Language } from "../site/text/words.ts";
import { AGENTS } from "../src/adapters/agents/index.ts";
import { FIELDS } from "../src/adapters/rules-file.ts";
import { HELP_GROUPS, help } from "../src/cli/help.ts";
import { EXIT_CODES } from "../src/domain/exit-codes.ts";
import { RUNAWAY_SHARE, SUSTAINED_FOR } from "../src/domain/memory-watch.ts";
import { MINUTE } from "../src/domain/rule.ts";
import { CLEAR_FORMS } from "./secret-forms.ts";
import { atTerminal, piped } from "./terminal.ts";

const ROOT = join(import.meta.dir, "..");
const read = (file: string) => readFileSync(join(ROOT, file), "utf8");
const LONG_DASH = new RegExp(`[${String.fromCharCode(0x2013, 0x2014)}]`);

/** Every string of a value, whatever its depth. */
const strings = (value: unknown): string[] =>
  typeof value === "string"
    ? [value]
    : value && typeof value === "object"
      ? Object.values(value).flatMap(strings)
      : [];
/** The shape of a block: its kind and, inside, the kinds and the number of items. */
const shape = (block: Block): unknown => ({
  kind: block.kind,
  items: "items" in block ? block.items.length : 0,
  inside: block.kind === "details" ? block.blocks.map(shape) : [],
});
/** The words between backticks. */
const quoted = (text: string) => [...text.matchAll(/`([^`]+)`/g)].map((one) => one[1] ?? "");
/** The same, the placeholders in angle brackets set aside. */
const codes = (text: string) => quoted(text).map((code) => code.replace(/<[^>]+>/g, "<>"));
const everything = (page: (typeof PAGES)[number], language: Language) =>
  strings(docIn(language, page)).join("\n");
/** The list of `docs/usage.md` of what stays in clear. */
const CLEAR_LIST = /What stays in clear:\n\n((?:- .*\n)+)/;
/** How the site opens the same list, one clause for each bullet, set apart by `;`. */
const CLEAR_OPENING: Record<Language, string> = {
  en: "What stays in clear:",
  fr: "Ce qui reste en clair",
};

/** The bullets or clauses of each page that say what stays in clear. */
function clearPassages(): [page: string, forms: string[]][] {
  const [, list = ""] = read("docs/usage.md").match(CLEAR_LIST) ?? [];
  return [
    ["docs/usage.md", list.trim().split("\n")],
    ...LANGUAGE_CODES.map((language): [string, string[]] => {
      const text = strings(docIn(language, "usage")).find((one) =>
        one.startsWith(CLEAR_OPENING[language]),
      );
      return [`the usage page in ${language}`, text?.split(";") ?? []];
    }),
  ];
}

describe("docs", () => {
  test.each(PAGES)("%s has the same sections and blocks in both languages", (page) => {
    const [en, fr] = LANGUAGE_CODES.map((language) => docIn(language, page));
    if (!en || !fr) throw new Error("missing language");
    expect(fr.sections.map(({ id }) => id)).toEqual(en.sections.map(({ id }) => id));
    expect(fr.sections.map(({ blocks }) => blocks.map(shape))).toEqual(
      en.sections.map(({ blocks }) => blocks.map(shape)),
    );
    for (const doc of [en, fr]) {
      expect(doc.title).not.toBe("");
      expect(doc.lead).not.toBe("");
      for (const section of doc.sections) {
        expect(section.title).not.toBe("");
        expect(section.short).not.toBe("");
        expect(section.lead).not.toBe("");
        expect(section.blocks.length).toBeGreaterThan(0);
      }
    }
    expect(codes(strings(fr).join("\n"))).toEqual(codes(strings(en).join("\n")));
  });

  // Both ways: a form of the table is quoted by every page, and a page quotes nothing the table does not hold.
  test.each(clearPassages())("%s says what stays in clear as CLEAR_FORMS does", (_, forms) => {
    for (const form of forms) expect(quoted(form), `no example in: ${form}`).not.toEqual([]);
    const examples = CLEAR_FORMS.flatMap(({ docs }) => docs);
    expect([...new Set(forms.flatMap(quoted))].sort()).toEqual([...new Set(examples)].sort());
  });

  test("the anchors are unique and the text has no long dash", () => {
    for (const language of LANGUAGE_CODES) {
      for (const page of PAGES) {
        const ids = docIn(language, page).sections.map(({ id }) => id);
        expect(new Set(ids).size).toBe(ids.length);
        expect(everything(page, language)).not.toMatch(LONG_DASH);
      }
    }
  });

  test("the link that install gives for permission rules leads to a section of the guide", () => {
    const slug = (title: string) => title.toLowerCase().replaceAll(" ", "-");
    const anchors = [...read("docs/usage.md").matchAll(/^#+ (.+)$/gm)].map(([, title = ""]) =>
      slug(title),
    );
    const linked = AGENTS.flatMap(({ afterInstall = [] }) => afterInstall).flatMap((said) =>
      [...said.matchAll(/docs\/usage\.md#([a-z-]+)/g)].map(([, anchor = ""]) => anchor),
    );
    expect(linked).not.toEqual([]);
    for (const anchor of linked) expect(anchors).toContain(anchor);
  });

  test("every path of the repository the docs name exists", () => {
    for (const page of PAGES)
      for (const language of LANGUAGE_CODES)
        for (const [, path = ""] of everything(page, language).matchAll(
          /`((?:src|tests|site|docs|\.github)\/[^`\s]*)`/g,
        ))
          expect(
            existsSync(join(ROOT, path.replace(/[*<].*$/, ""))),
            `${path} does not exist`,
          ).toBe(true);
  });

  // What `menisk help` shows is what the guide teaches: a command or an option added to one is missing from the other.
  test("every command and option of `menisk help` is in both guides and in docs/usage.md", () => {
    const shown = atTerminal(help(), { columns: 120, plain: true });
    // What the page says of the two it does not list: the hook, which the agents call, and the version.
    expect(shown).toContain("hook");
    expect(shown).toContain("--version");
    const commands = [
      ...HELP_GROUPS.flatMap(({ entries }) => entries.map(({ name }) => name)),
      "hook",
      "--version",
    ];
    const options = [...shown.matchAll(/--[a-z][a-z-]*/g)].map((one) => one[0]);
    const values = [...shown.matchAll(/--by ([a-z|]+)/g)].flatMap((one) =>
      (one[1] ?? "").split("|"),
    );
    expect(commands.length).toBeGreaterThan(5);
    const places = [
      ["docs/usage.md", read("docs/usage.md")],
      ...LANGUAGE_CODES.map(
        (language) => [`usage ${language}`, everything("usage", language)] as const,
      ),
    ] as const;
    for (const [name, text] of places) {
      for (const word of commands)
        expect(text.includes(`menisk ${word}`), `${name} shows no command menisk ${word}`).toBe(
          true,
        );
      for (const word of new Set([...options, ...values]))
        expect(text.includes(word), `${name} shows no ${word}`).toBe(true);
    }
  });

  // A pipe drops the legend, so a fact in a legend is lost to an agent: the help says the same through a pipe.
  test("`menisk help` through a pipe still says every command, the hook, the version and the variables", () => {
    const shown = piped(help());
    for (const { entries } of HELP_GROUPS)
      for (const { name } of entries) expect(shown).toContain(name);
    for (const word of [
      "hook",
      "--version",
      "MENISK_NO_UPDATE_CHECK",
      "NO_COLOR",
      "--fresh runs a check again",
      "Its input, output and exit code pass through",
    ])
      expect(shown).toContain(word);
  });

  test("the fields of a rule and the files of the agents are in the docs", () => {
    const fieldsIn = (table: string) =>
      [...table.matchAll(/^\| `([a-zA-Z]+)`\s*\|/gm)].map((one) => one[1] ?? "").toSorted();
    const architecture = (read("docs/architecture.md").split("### A rule of")[1] ?? "").split(
      "\n#",
    )[0];
    const usage = (read("docs/usage.md").split("| Field ")[1] ?? "").split("\n\n")[0];
    const fields = Object.keys(FIELDS).toSorted();
    expect(fieldsIn(architecture ?? "")).toEqual(fields);
    expect(fieldsIn(usage ?? "")).toEqual(fields);
    const agents = [...read("docs/usage.md").matchAll(/^\| [^|]+\| `([^`]+)`\s*\|/gm)].map(
      (one) => one[1] ?? "",
    );
    expect(agents.length).toBe(4);
    for (const language of LANGUAGE_CODES) {
      for (const field of fields) {
        expect(everything("usage", language)).toContain(`\`${field}\``);
        expect(everything("architecture", language)).toContain(`\`${field}\``);
      }
      for (const file of agents) expect(everything("usage", language)).toContain(file);
    }
  });

  // The numbers of the guard against a runaway and the exit codes live in the code: the pages say them, never own them.
  describe("the figures that the code owns", () => {
    const usageMd = read("docs/usage.md");
    const exitCodesOf = (text: string) =>
      [...text.matchAll(/^\| (\d+)\s*\|/gm), ...text.matchAll(/^`(\d+)`$/gm)]
        .map((one) => Number(one[1]))
        .toSorted((a, b) => a - b);
    const usageIn = (language: Language) =>
      strings(docIn(language, "usage").sections.flatMap(({ blocks }) => blocks))
        .filter((text) => /^`\d+`$/.test(text))
        .join("\n");
    const CODES = Object.values(EXIT_CODES).toSorted((a, b) => a - b);

    test("docs/usage.md and both usage pages list exactly the exit codes of the program", () => {
      expect(exitCodesOf(usageMd)).toEqual(CODES);
      for (const language of LANGUAGE_CODES) expect(exitCodesOf(usageIn(language))).toEqual(CODES);
    });

    const places = [
      ["docs/usage.md", () => usageMd, "en"],
      ["docs/architecture.md", () => read("docs/architecture.md"), "en"],
      ...PAGES.flatMap((page) =>
        LANGUAGE_CODES.map(
          (language) =>
            [`${page} ${language}`, () => everything(page, language), language] as const,
        ),
      ),
    ] as const;
    const NAMES_THE_GUARD = /runaway|ran away|emball/i;

    test("every page that names the guard says its share and its span as the code has them", () => {
      const naming = places.filter(([, text]) => NAMES_THE_GUARD.test(text()));
      expect(naming.map(([name]) => name).toSorted()).toEqual([
        "architecture en",
        "architecture fr",
        "docs/architecture.md",
        "docs/usage.md",
        "usage en",
        "usage fr",
      ]);
      for (const [name, text, language] of naming) {
        const share = RUNAWAY_SHARE.toLocaleString(language);
        const span = new Intl.NumberFormat(language, {
          style: "unit",
          unit: "minute",
          unitDisplay: "long",
        }).format(SUSTAINED_FOR / MINUTE);
        expect(text(), `${name} lacks the share ${share}`).toContain(share);
        expect(text(), `${name} lacks the span ${span}`).toContain(span);
      }
    });
  });

  const MUST: Record<(typeof PAGES)[number], string[]> = {
    usage: ["menisk install", "rules.json", "|| exit 0", "menisk uninstall"],
    architecture: ["src/domain", "src/app", "src/adapters", "src/cli", "|| exit 0", "rules.json"],
    legal: ["GitHub, Inc.", "localStorage", "MENISK_NO_UPDATE_CHECK", "Apache"],
  };
  test.each(PAGES)("%s still says what it must", (page) => {
    for (const language of LANGUAGE_CODES)
      for (const word of MUST[page])
        expect(everything(page, language), `${page} ${language} lacks ${word}`).toContain(word);
  });
});
