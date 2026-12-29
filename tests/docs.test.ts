import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { ledBy, linksLed } from "../site/kit/build/links.ts";
import {
  codeBlocks,
  fromFirstPart,
  headingsOf,
  htmlOf,
  picturesIn,
  shownOnGitHub,
} from "../site/kit/build/markdown.ts";
import { TONE_NAMES } from "../site/kit/build/spoken.ts";
import { DOCS, type DocPage } from "../site/pages.ts";
import { AUTHOR } from "../site/repository.ts";
import { DEFAULT_LANGUAGE, LANGUAGE_CODES, type Language, wordsIn } from "../site/text/words.ts";
import { AGENTS } from "../src/adapters/agents/index.ts";
import { FIELDS } from "../src/adapters/rules-file.ts";
import { splitCommand } from "../src/cli/arguments.ts";
import { COMMANDS } from "../src/cli/commands.ts";
import { HELP_GROUPS, help } from "../src/cli/help.ts";
import { COMMAND_MAX } from "../src/cli/terminal/pipe.ts";
import { PASSES_TO_TRUST, REMEMBERED_RUNS } from "../src/domain/estimate.ts";
import { EXIT_CODES } from "../src/domain/exit-codes.ts";
import { parseJson } from "../src/domain/json.ts";
import { RUNAWAY_SHARE, SUSTAINED_FOR } from "../src/domain/memory-watch.ts";
import { LANES, POLL, POLL_PER_PLACE, pauseBeforeAsk } from "../src/domain/queue.ts";
import { HEAVY_CLASSES, TOOLS, type Tool } from "../src/domain/tools.ts";
import { MINUTE, SECOND } from "../src/domain/units.ts";
import { LAUNCHERS } from "../src/domain/wrappers.ts";
import { CLEAR_FORMS } from "./secret-forms.ts";
import { atTerminal, piped } from "./terminal.ts";

const ROOT = join(import.meta.dir, "..");
/** Each mechanism in full: English only, and no page of the site. */
const INTERNALS = "docs/internals.md";
const README = "README.md";
const read = (file: string) => readFileSync(join(ROOT, file), "utf8");
/** An apostrophe written straight: after a letter, whatever follows, inside a word or at the end of a possessive. */
const STRAIGHT = /\p{L}'/u;
const LONG_DASH = new RegExp(`[${String.fromCharCode(0x2013, 0x2014)}]`);

/** Every string of a value, whatever its depth. */
const strings = (value: unknown): string[] =>
  typeof value === "string"
    ? [value]
    : value && typeof value === "object"
      ? Object.values(value).flatMap(strings)
      : [];
/** The words of the site in a language, those that the text engine writes included. */
const wordsOf = (language: Language) => [
  ...strings(wordsIn(language)),
  ...strings(TONE_NAMES[language]),
];
/** The words between backticks. */
const quoted = (text: string) => [...text.matchAll(/`([^`]+)`/g)].map((one) => one[1] ?? "");
/** A doc in a language. A translation holds the code, the links and the numbers of the first, or the build refuses it
    (site-kit-text.test.ts): what only those say is read in the first alone. */
const fileOf = (page: DocPage, language: Language) =>
  `docs/${page}${language === DEFAULT_LANGUAGE ? "" : `.${language}`}.md`;
const docIn = (page: DocPage, language: Language) => read(fileOf(page, language));
const EVERY_DOC = DOCS.flatMap((page) =>
  LANGUAGE_CODES.map((language) => [fileOf(page, language), page, language] as const),
);
/** The pages a person reads in the repository, in the first language. */
const PAGES = [
  ...DOCS.map((page) => fileOf(page, DEFAULT_LANGUAGE)),
  INTERNALS,
  README,
  "CONTRIBUTING.md",
  "SECURITY.md",
];
/** The links of a page, each with what it leads to. */
function linksOf(file: string): ReturnType<typeof ledBy>[] {
  const links: ReturnType<typeof ledBy>[] = [];
  linksLed(shownOnGitHub(read(file)), (_, link) => {
    links.push(ledBy(link, file));
  });
  return links;
}
/** The commands of `menisk` in a text, where `before` stands before each. A name is read whole: `uninstall-all` does not
    pass for `uninstall`. An option is none, and so is `Menisk`, which begins a sentence. */
const commandsAfter = (before: string, text: string) =>
  Array.from(
    text.matchAll(new RegExp(`${before}menisk ([a-zA-Z_][\\w-]*)`, "gm")),
    ([, name = ""]) => name,
  );
/** Those that a page names: between backticks, and at the start of a line of a block of code. */
const commandsOf = (markdown: string) => [
  ...commandsAfter("`", markdown),
  ...codeBlocks(markdown).flatMap((block) => commandsAfter("^(?:\\$ )?", block)),
];
/** The folders that git ignores: a doc may name one, which stands there only once it is built. */
const IGNORED = read(".gitignore")
  .split("\n")
  .filter((line) => line.endsWith("/"));
/** A text without its blocks and words of code. */
const prose = (markdown: string) => markdown.replace(/^```[\s\S]*?^```$|`[^`]*`/gm, "code");
/** The list of `docs/usage.md` of what stays in clear. */
const CLEAR_LIST = /What stays in clear:\n\n((?:- .*\n)+)/;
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

/** The heading of the permission section of each guide. */
const PERMISSIONS: Record<Language, string> = {
  en: "\n## Permission rules\n",
  fr: "\n## Règles de permission\n",
};
/** The permission section of each guide: its words and its block of Claude Code settings. */
const permissionSections = LANGUAGE_CODES.map((language) => {
  const [, guide = ""] = docIn("usage", language).split(PERMISSIONS[language]);
  const [section = ""] = guide.split("\n## ");
  const [, pasted = ""] = section.match(/^```json\n([\s\S]*?)^```$/m) ?? [];
  return [fileOf("usage", language), section, pasted, language] as const;
});

describe("docs", () => {
  test.each(permissionSections)(
    "%s writes the permission rules that hold",
    (_, text, __, language) => {
      // A rule of Gemini CLI is its whole table.
      const written = [
        ...text.matchAll(/(?:Bash|prefix_rule)\([^)]*\)|\[\[rule\]\](?:\n\w+ = .*)*/g),
      ];
      expect([...new Set(written.map(([rule]) => rule))].sort()).toEqual(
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

  test.each(permissionSections)(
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

  // Both ways: a form of the table is quoted by the page, and the page quotes nothing the table does not hold.
  test("docs/usage.md says what stays in clear as CLEAR_FORMS does", () => {
    const forms = read("docs/usage.md").match(CLEAR_LIST)?.[1]?.trim().split("\n") ?? [];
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
      [INTERNALS]: [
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

  test.each([...EVERY_DOC.map(([file]) => file), INTERNALS])("%s has no long dash", (file) => {
    expect(read(file)).not.toMatch(LONG_DASH);
  });

  test.each(LANGUAGE_CODES)("the words of the site in %s have no long dash", (language) => {
    expect(wordsOf(language).filter((text) => LONG_DASH.test(text))).toEqual([]);
  });

  test("the words of the site and the French docs have curly apostrophes, but in code", () => {
    const texts = [
      ...LANGUAGE_CODES.map((language) => [language, wordsOf(language)] as const),
      ...DOCS.map((page) => [page, docIn(page, "fr").split("\n\n")] as const),
    ];
    for (const [name, all] of texts)
      expect([name, all.map(prose).filter((text) => STRAIGHT.test(text))]).toEqual([name, []]);
  });

  test("the link that install gives for permission rules leads to a section of the guide", () => {
    const anchors = headingsOf(shownOnGitHub(read("docs/usage.md")));
    const linked = AGENTS.map(({ permissionRules }) => permissionRules).flatMap((said) =>
      [...said.matchAll(/docs\/usage\.md#([a-z-]+)/g)].map(([, anchor = ""]) => anchor),
    );
    expect(linked).not.toEqual([]);
    for (const anchor of linked) expect(anchors).toContain(anchor);
  });

  test("every link of a page leads to a file, and to a part it has", () => {
    const inside = PAGES.flatMap((file) =>
      linksOf(file).flatMap((led) => ("path" in led ? [{ file, ...led }] : [])),
    );
    expect(inside).not.toEqual([]);
    const dead = inside.filter(
      ({ path, id }) =>
        !existsSync(join(ROOT, path)) ||
        (id !== "" && !headingsOf(shownOnGitHub(read(path))).includes(id)),
    );
    expect(dead).toEqual([]);
  });

  // A picture asked of another site is a broken one each time that site does not answer.
  test("every picture of a page is a file of the repository", () => {
    const shown = PAGES.flatMap((file) =>
      picturesIn(shownOnGitHub(read(file))).map((address) => join(dirname(file), address)),
    );
    expect(shown).not.toEqual([]);
    expect(shown.filter((path) => !existsSync(join(ROOT, path)))).toEqual([]);
  });

  // A tag written bare in a sentence is not shown. The head of the README is HTML that GitHub draws.
  test.each(PAGES)("%s holds no HTML but a part that folds", (file) => {
    const text = read(file);
    expect(() => htmlOf(file === README ? fromFirstPart(text) : text)).not.toThrow();
  });

  test.each(PAGES)("%s names no command that menisk has not", (file) => {
    expect(commandsOf(read(file)).filter((name) => !Object.hasOwn(COMMANDS, name))).toEqual([]);
  });

  test("every path of the repository the docs name exists", () => {
    for (const file of PAGES)
      for (const [, path = ""] of read(file).matchAll(
        /`((?:src|tests|site|docs|\.github)\/[^`\s]*)`/g,
      ))
        if (!IGNORED.some((folder) => `${path}/`.startsWith(folder)))
          expect(
            existsSync(join(ROOT, path.replace(/[*<].*$/, ""))),
            `${path} does not exist`,
          ).toBe(true);
  });

  // What `menisk help` shows is what the guide teaches: a command or an option added to one is missing from the other.
  test("every command and option of `menisk help` is in docs/usage.md", () => {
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
    const guide = read("docs/usage.md");
    for (const word of commands) expect(guide).toContain(`menisk ${word}`);
    for (const word of new Set([...options, ...values])) expect(guide).toContain(word);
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

  // The rows of the guides are written from the table: a tool added, or a word of one, is in both or fails here.
  test.each(["docs/usage.md", "docs/usage.fr.md"])("%s lists the tools of the table", (file) => {
    const shown = ({ programs, heavy = {} }: Tool) => {
      const names = programs.map((name) => `\`${name}\``).join(", ");
      const words = HEAVY_CLASSES.flatMap((name) => heavy[name] ?? []).map((word) => `\`${word}\``);
      return words.length > 0 ? `${names} (${words.join(", ")})` : names;
    };
    const rows = [...new Set(TOOLS.map(({ language }) => language))].map((language) => {
      const tools = TOOLS.filter((tool) => tool.language === language);
      return `| ${language} | ${tools.map(shown).join("; ")} |`;
    });
    expect(read(file)).toContain(rows.join("\n"));
  });

  test.each(["docs/usage.md", "docs/usage.fr.md"])(
    "%s names every launcher of the table",
    (file) => {
      const page = read(file);
      for (const { program, verbs } of LAUNCHERS) {
        expect(page).toContain(`\`${[program, ...verbs].join(" ")}`);
      }
    },
  );

  test("the fields of a rule are in the docs, and the files of the agents in the guide", () => {
    const fieldsIn = (table: string) =>
      [...table.matchAll(/^\| `([a-zA-Z]+)`\s*\|/gm)].map((one) => one[1] ?? "").toSorted();
    const architecture = (read(INTERNALS).split("### A rule of")[1] ?? "").split("\n#")[0];
    const usage = (read("docs/usage.md").split("| Field ")[1] ?? "").split("\n\n")[0];
    const fields = Object.keys(FIELDS).toSorted();
    expect(fieldsIn(architecture ?? "")).toEqual(fields);
    expect(fieldsIn(usage ?? "")).toEqual(fields);
    const machine = read("docs/usage.md").split("## What it does to your machine")[1] ?? "";
    const agents = [...(machine.split("\n## ")[0] ?? "").matchAll(/^\| [^|]+\| `([^`]+)`\s*\|/gm)];
    expect(agents.length).toBe(4);
  });

  // The numbers of the guard against a runaway and the exit codes live in the code: the pages say them, never own them.
  describe("the figures that the code owns", () => {
    test("docs/usage.md lists exactly the exit codes of the program", () => {
      const listed = [...read("docs/usage.md").matchAll(/^\| `?(\d+)`?\s*\|/gm)].map(([, code]) =>
        Number(code),
      );
      const codes = Object.values(EXIT_CODES).toSorted((a, b) => a - b);
      expect(listed.toSorted((a, b) => a - b)).toEqual(codes);
    });

    const places: [name: string, text: string, language: Language][] = [
      ...EVERY_DOC.map(([file, , language]): [string, string, Language] => [
        file,
        read(file),
        language,
      ]),
      [INTERNALS, read(INTERNALS), "en"],
    ];
    const NAMES_THE_GUARD = /runaway|ran away|emball/i;

    test("every page that names the guard says its share and its span as the code has them", () => {
      const naming = places.filter(([, text]) => NAMES_THE_GUARD.test(text));
      expect(naming.map(([name]) => name).toSorted()).toEqual([
        INTERNALS,
        "docs/usage.fr.md",
        "docs/usage.md",
      ]);
      for (const [name, text, language] of naming) {
        const share = RUNAWAY_SHARE.toLocaleString(language);
        const span = new Intl.NumberFormat(language, {
          style: "unit",
          unit: "minute",
          unitDisplay: "long",
        }).format(SUSTAINED_FOR / MINUTE);
        expect(text, `${name} lacks the share ${share}`).toContain(share);
        expect(text, `${name} lacks the span ${span}`).toContain(span);
      }
    });

    // The home page says the rule too: its sentences that are built with a number are read as they come out.
    const pacing: typeof places = [
      ...places,
      [README, read(README), "en"],
      ...LANGUAGE_CODES.map((language): [string, string, Language] => [
        `home ${language}`,
        strings(wordsIn(language)).join("\n"),
        language,
      ]),
    ];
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
        expect(text, `${name} gives the old rule`).not.toMatch(flat(language));
    });

    test("every page that says when a job asks again says it as the code has it", () => {
      const naming = pacing.filter(([, text]) => NAMES_THE_PACE.test(text));
      expect(naming.map(([name]) => name).toSorted()).toEqual([INTERNALS, "home en", "home fr"]);
      for (const [name, text, language] of naming) {
        const { count, duration } = wordsIn(language);
        // The home page gives the longest pause alone, its count in words before the unit of both languages.
        const figures = name.startsWith("home")
          ? [`${count(POLL / SECOND)} second`]
          : [duration(POLL), duration(POLL_PER_PLACE)];
        for (const figure of figures)
          expect(text.replaceAll("\u00a0", " "), `${name} lacks ${figure}`).toContain(
            figure.replaceAll("\u00a0", " "),
          );
      }
      const written = read(INTERNALS).replaceAll(/\s+/g, " ");
      expect(written).toContain(`from place ${Math.ceil(POLL / POLL_PER_PLACE)} on`);
      expect(written).toContain(`at most ${MORE_LOOKS} times a minute more`);
    });
  });

  const MUST: Record<DocPage, string[]> = {
    usage: ["menisk install", "rules.json", "|| exit 0", "menisk uninstall"],
    architecture: ["src/domain", "src/app", "src/adapters", "src/cli", "|| exit 0", "rules.json"],
  };
  test.each(EVERY_DOC)("%s still says what it must", (_, page, language) => {
    for (const word of MUST[page]) expect(docIn(page, language)).toContain(word);
  });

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
    expect(prose(text)).not.toMatch(STRAIGHT);
  });
});
