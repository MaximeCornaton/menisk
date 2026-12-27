import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DOCS, type DocPage } from "../site/pages.ts";
import { AUTHOR } from "../site/repository.ts";
import { docIn } from "../site/text/docs/index.ts";
import type { Block } from "../site/text/docs/types.ts";
import { LANGUAGE_CODES, type Language, wordsIn } from "../site/text/words.ts";
import { AGENTS } from "../src/adapters/agents/index.ts";
import { FIELDS } from "../src/adapters/rules-file.ts";
import { splitCommand } from "../src/cli/arguments.ts";
import { HELP_GROUPS, help } from "../src/cli/help.ts";
import { COMMAND_MAX } from "../src/cli/terminal/pipe.ts";
import { PASSES_TO_TRUST, REMEMBERED_RUNS } from "../src/domain/estimate.ts";
import { EXIT_CODES } from "../src/domain/exit-codes.ts";
import { parseJson } from "../src/domain/json.ts";
import { RUNAWAY_SHARE, SUSTAINED_FOR } from "../src/domain/memory-watch.ts";
import { LANES, POLL, POLL_PER_PLACE, pauseBeforeAsk } from "../src/domain/queue.ts";
import { MINUTE, SECOND } from "../src/domain/units.ts";
import { CLEAR_FORMS } from "./secret-forms.ts";
import { atTerminal, piped } from "./terminal.ts";

const ROOT = join(import.meta.dir, "..");
const read = (file: string) => readFileSync(join(ROOT, file), "utf8");
/** An apostrophe written straight: after a letter, whatever follows, inside a word or at the end of a possessive. */
const STRAIGHT = /\p{L}'/u;
const LONG_DASH = new RegExp(`[${String.fromCharCode(0x2013, 0x2014)}]`);

/** Every string of a value, whatever its depth, but what stands under a key of `without`. */
const strings = (value: unknown, without: readonly string[] = []): string[] =>
  typeof value === "string"
    ? [value]
    : value && typeof value === "object"
      ? Object.entries(value).flatMap(([key, one]) =>
          without.includes(key) ? [] : strings(one, without),
        )
      : [];
/** The keys of a block under which stands what a terminal takes or shows: code, not text. */
const TERMINAL_KEYS = ["command", "lines"];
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
const everything = (page: DocPage, language: Language) => strings(docIn(language, page)).join("\n");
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

/** What Menisk accepts for one command: plain, an option before `--`, a wrapper or an argument after it. */
const queued = (command: string) => [
  `menisk run -- ${command}`,
  `menisk run --timeout 40 -- ${command}`,
  `menisk run -- timeout 600 ${command}`,
  `menisk run -- ${command} --watch`,
];
/** The command the guide allows, the one it refuses, and one it says nothing of. */
const [ALLOWED, REFUSED, OTHER] = ["npm test", "npm install", "rm -rf build"];
const LINES = [...queued(ALLOWED), ...queued(REFUSED), `menisk run -- ${OTHER}`];
/** The queued forms of the allowed command that a narrow rule reads: those with nothing before the command. */
const NARROW = [`menisk run -- ${ALLOWED}`, `menisk run -- ${ALLOWED} --watch`];
const PLAIN = LINES.filter((line) => line.startsWith("menisk run -- "));

/** A rule of Gemini CLI is a table: each of its lines decides what it does. */
const GEMINI_RULE = [
  "[[rule]]",
  'toolName = "run_shell_command"',
  'commandRegex = "menisk run .*npm install"',
  'decision = "deny"',
  "priority = 100",
].join("\n");

/**
 * Every rule the guide writes, with the queued commands it matches: what a person must add, what must
 * never be allowed, and their own rules, which no longer match any.
 */
const GUIDE_RULES: Record<string, string[]> = {
  "Bash(npm test *)": [],
  "Bash(npm install *)": [],
  "Bash(menisk run -- npm test *)": NARROW,
  "Bash(menisk run * npm install*)": queued(REFUSED),
  "Bash(menisk run *)": LINES,
  "Bash(menisk run -- *)": PLAIN,
  [GEMINI_RULE]: queued(REFUSED),
};
/** Codex reads words, not text: its example is held as written. */
const CODEX_RULE =
  'prefix_rule(pattern = ["menisk", "run", "--", "npm", "install"], decision = "forbidden")';
/** The lists of the block a person pastes in their Claude Code settings. */
const PASTED = {
  allow: ["Bash(menisk run -- npm test *)"],
  deny: ["Bash(menisk run * npm install*)"],
};

/**
 * A rule as its agent's page says it matches. Claude Code (code.claude.com/docs/en/permissions): `*` is any
 * text, and a rule whose only `*` ends it after a space matches the command without arguments too. Gemini CLI
 * (geminicli.com/docs/reference/policy-engine): the expression is read from the start of the command.
 */
function ruleMatches(rule: string, line: string): boolean {
  const [, regex] = rule.match(/^commandRegex = "(.*)"$/m) ?? [];
  if (regex !== undefined) return new RegExp(`^(?:${regex})`).test(line);
  const pattern = rule.slice("Bash(".length, -1);
  const bare = pattern.endsWith(" *") && pattern.split("*").length === 2;
  const source = (bare ? pattern.slice(0, -2) : pattern)
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${source}${bare ? "( .*)?" : ""}$`).test(line);
}

/** What each permission section must say in its language: without one of these, the advice misleads. */
const PERMISSION_WORDS: Record<Language, string[]> = {
  en: [
    "does not match `menisk run -- npm test`",
    "refuses or asks too",
    "can always be written in a way they do not see",
    "security boundary",
    "Deny wins over ask",
    "the highest priority wins",
    "Never allow",
  ],
  fr: [
    "ne correspond pas à `menisk run -- npm test`",
    "refuse ou qui demande",
    "peut toujours s’écrire d’une façon qu’elles ne voient pas",
    "barrière de sécurité",
    "Le refus l’emporte sur la demande",
    "la priorité la plus haute l’emporte",
    "N’autorisez jamais",
  ],
};

/** The permission section of each guide: its words, its block of Claude Code settings, its language. */
function permissionSections(): [page: string, text: string, block: string, language: Language][] {
  const [, guide = ""] = read("docs/usage.md").split("## Permission rules\n");
  const section = guide.split("\n## ")[0] ?? "";
  const [pasted = ""] = section.match(/^ {4}"permissions": \{\n[\s\S]*?^ {4}\}$/m) ?? [];
  return [
    ["docs/usage.md", section, pasted, "en"],
    ...LANGUAGE_CODES.map((language): [string, string, string, Language] => {
      const page = docIn(language, "usage").sections.find(({ id }) => id === "permissions");
      const block = page?.blocks.find((one) => one.kind === "terminal" && one.name === "json");
      const lines = block?.kind === "terminal" ? block.lines : [];
      return [
        `the usage page in ${language}`,
        strings(page).join("\n"),
        lines.join("\n"),
        language,
      ];
    }),
  ];
}

describe("docs", () => {
  test.each(permissionSections())(
    "%s writes the permission rules that hold",
    (_, text, __, language) => {
      // A rule of Gemini CLI is its whole table: docs/usage.md indents its lines, the site does not.
      const written = [
        ...text.matchAll(/(?:Bash|prefix_rule)\([^)]*\)|\[\[rule\]\](?:\n(?: {4})?\w+ = .*)*/g),
      ];
      expect([...new Set(written.map(([rule]) => rule.replace(/^ {4}/gm, "")))].sort()).toEqual(
        [...Object.keys(GUIDE_RULES), CODEX_RULE].sort(),
      );
      for (const words of PERMISSION_WORDS[language]) expect(text).toContain(words);
      for (const [rule, matched] of Object.entries(GUIDE_RULES))
        expect([rule, LINES.filter((line) => ruleMatches(rule, line))]).toEqual([
          rule,
          LINES.filter((line) => matched.includes(line)),
        ]);
      for (const line of LINES) expect(() => splitCommand(line.split(" ").slice(2))).not.toThrow();
    },
  );

  test.each(permissionSections())(
    "%s gives a block that allows one command and refuses another",
    (_, __, block) => {
      const pasted = parseJson(`{${block}}`);
      expect(pasted).toEqual({ permissions: PASTED });
      const matched = (rules: string[]) =>
        LINES.filter((line) => rules.some((rule) => ruleMatches(rule, line)));
      const [allowed, denied] = [matched(PASTED.allow), matched(PASTED.deny)];
      expect(allowed).not.toEqual([]);
      expect(denied).not.toEqual([]);
      // A refusal wins: an allowed command the block also refuses is a dead line, and no way is left.
      expect(allowed.filter((line) => denied.includes(line))).toEqual([]);
    },
  );

  test.each(DOCS)("%s has the same sections and blocks in both languages", (page) => {
    const [en, fr] = LANGUAGE_CODES.map((language) => docIn(language, page));
    if (!en || !fr) throw new Error("missing language");
    expect(fr.sections.map(({ id }) => id)).toEqual(en.sections.map(({ id }) => id));
    // The page finds a section by what follows the # of its address, as it is written there (site/docs.ts).
    for (const { id } of en.sections) expect(encodeURIComponent(id)).toBe(id);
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

  test("the pages of docs/ give the runs remembered and the passes that price a command", () => {
    const newer = `${REMEMBERED_RUNS} newer runs are in, ${PASSES_TO_TRUST} of which`;
    const phrases = {
      "docs/usage.md": [
        `the last ${REMEMBERED_RUNS} runs, and the last ${PASSES_TO_TRUST}`,
        `until ${PASSES_TO_TRUST} of them count`,
        newer,
      ],
      "docs/architecture.md": [
        `the last ${REMEMBERED_RUNS}, and the last ${PASSES_TO_TRUST}`,
        `Until ${PASSES_TO_TRUST} of them`,
        `Once ${PASSES_TO_TRUST} runs of its kind`,
        newer,
      ],
    };
    for (const [file, sayings] of Object.entries(phrases)) {
      const written = read(file).replaceAll(/\s+/g, " ");
      for (const said of sayings) expect(written, `${file} lacks "${said}"`).toContain(said);
    }
  });

  test("docs/usage.md gives the length a pipe cuts a command to", () => {
    expect(read("docs/usage.md")).toContain(`wider than ${COMMAND_MAX} cells`);
  });

  test("the anchors are unique and the text has no long dash", () => {
    for (const language of LANGUAGE_CODES) {
      for (const page of DOCS) {
        const ids = docIn(language, page).sections.map(({ id }) => id);
        expect(new Set(ids).size).toBe(ids.length);
        expect(everything(page, language)).not.toMatch(LONG_DASH);
      }
    }
  });

  test("the site writes its apostrophes curly, but in code", () => {
    const prose = (value: unknown) =>
      strings(value, TERMINAL_KEYS).map((text) => text.replace(/`[^`]*`/g, "code"));
    for (const language of LANGUAGE_CODES)
      for (const [name, value] of [
        ["words", wordsIn(language)],
        ...DOCS.map((page) => [page, docIn(language, page)] as const),
      ] as const)
        expect([language, name, prose(value).filter((text) => STRAIGHT.test(text))]).toEqual([
          language,
          name,
          [],
        ]);
  });

  test("the link that install gives for permission rules leads to a section of the guide", () => {
    const slug = (title: string) => title.toLowerCase().replaceAll(" ", "-");
    const anchors = [...read("docs/usage.md").matchAll(/^#+ (.+)$/gm)].map(([, title = ""]) =>
      slug(title),
    );
    const linked = AGENTS.map(({ permissionRules }) => permissionRules).flatMap((said) =>
      [...said.matchAll(/docs\/usage\.md#([a-z-]+)/g)].map(([, anchor = ""]) => anchor),
    );
    expect(linked).not.toEqual([]);
    for (const anchor of linked) expect(anchors).toContain(anchor);
  });

  test("every path of the repository the docs name exists", () => {
    for (const page of DOCS)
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
      ...DOCS.flatMap((page) =>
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

    // The home page says the rule too: its sentences that are built with a number are read as they come out.
    const pacing = [
      ...places,
      ["README.md", () => read("README.md"), "en"],
      ...LANGUAGE_CODES.map(
        (language) =>
          [`home ${language}`, () => strings(wordsIn(language)).join("\n"), language] as const,
      ),
    ] as const;
    const NAMES_THE_PACE = /asks? again|redemande/;
    /** The rule that was: one pause for every job. */
    const flat = (language: Language) =>
      new RegExp(
        `(every|toutes les)\\s(${POLL / SECOND}|${wordsIn(language).count(POLL / SECOND)})\\s(s\\b|second)`,
        "i",
      );
    /** What the two lanes look more in a minute, at most, than if every waiting job paused for `POLL`. */
    const MORE_LOOKS = Math.floor(
      LANES.length *
        Array.from({ length: Math.ceil(POLL / POLL_PER_PLACE) }, (_, at) => at + 1).reduce(
          (sum, place) => sum + MINUTE / pauseBeforeAsk(place) - MINUTE / POLL,
          0,
        ),
    );

    test("no page says that every waiting job asks after the same time", () => {
      for (const [name, text, language] of pacing)
        expect(text(), `${name} gives the old rule`).not.toMatch(flat(language));
    });

    test("every page that says when a job asks again says it as the code has it", () => {
      const naming = pacing.filter(([, text]) => NAMES_THE_PACE.test(text()));
      expect(naming.map(([name]) => name).toSorted()).toEqual([
        "architecture en",
        "architecture fr",
        "docs/architecture.md",
        "home en",
        "home fr",
      ]);
      for (const [name, text, language] of naming) {
        const { count, duration } = wordsIn(language);
        // The home page gives the longest pause alone, its count in words before the unit of both languages.
        const figures = name.startsWith("home")
          ? [`${count(POLL / SECOND)} second`]
          : [duration(POLL), duration(POLL_PER_PLACE)];
        for (const figure of figures)
          expect(text().replaceAll("\u00a0", " "), `${name} lacks ${figure}`).toContain(
            figure.replaceAll("\u00a0", " "),
          );
      }
      const written = read("docs/architecture.md").replaceAll(/\s+/g, " ");
      expect(written).toContain(`from place ${Math.ceil(POLL / POLL_PER_PLACE)} on`);
      expect(written).toContain(`at most ${MORE_LOOKS} times a minute more`);
    });
  });

  const MUST: Record<DocPage, string[]> = {
    usage: ["menisk install", "rules.json", "|| exit 0", "menisk uninstall"],
    architecture: ["src/domain", "src/app", "src/adapters", "src/cli", "|| exit 0", "rules.json"],
  };
  test.each(DOCS)("%s still says what it must", (page) => {
    for (const language of LANGUAGE_CODES)
      for (const word of MUST[page])
        expect(everything(page, language), `${page} ${language} lacks ${word}`).toContain(word);
  });

  // The legal page is not written in blocks: its words are the Markdown of the repository (site/build/texts.ts).
  test.each(["site/legal.md", "site/legal.fr.md"])("%s says what it must", (file) => {
    const text = read(file);
    const must = [
      "GitHub, Inc.",
      "88 Colin P. Kelly",
      "localStorage",
      "MENISK_NO_UPDATE_CHECK",
      "2026",
    ];
    for (const word of [...must, "Apache", AUTHOR.name]) expect(text).toContain(word);
    expect(text).not.toMatch(LONG_DASH);
    expect(text.replace(/`[^`]*`/g, "code")).not.toMatch(STRAIGHT);
  });
});
