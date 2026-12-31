import { describe, expect, test } from "bun:test";
import { ruleFor } from "../../src/domain/classify.ts";
import { NormalLine } from "../../src/domain/command-line.ts";
import { ANY_COMMAND, DEFAULT_RULES } from "../../src/domain/default-rules.ts";
import { LIGHT } from "../../src/domain/machine.ts";
import { keepsPass } from "../../src/domain/pass.ts";
import { isRefused, type Rule, type Where } from "../../src/domain/rule.ts";
import { simpleCommands } from "../../src/domain/shell-line.ts";

const REPOSITORY = "/repository/.git";

/** A folder of a repository, as `readFolder` says it: relative, with a trailing slash, empty at the top. */
const place = (
  given: {
    folders?: string[];
    holds?: string[];
    folder?: string;
    repository?: string | undefined;
  } = {},
): Where => ({
  repository: "repository" in given ? given.repository : REPOSITORY,
  folder: given.folder ?? "",
  place: {
    isFolder: (path) => (given.folders ?? ["src", "."]).includes(path),
    repositoryHas: (path) => (given.holds ?? []).includes(path),
  },
});

const rule = (given: Partial<Rule>): Rule => ({
  class: "class",
  why: "reason",
  match: /^/,
  cost: 4,
  timeout: 30,
  cached: false,
  ...given,
});

const classOf = (line: string, rules: Rule[], where: Where) =>
  ruleFor(NormalLine.of(line.split(" ")), rules, where).rule.class;

describe("what any repository has", () => {
  test.each([
    // One command, its class, its memory before any measure, whether a pass is kept.
    ["npx eslint src/a.ts", "lint of named files", 3, false],
    ["menisk status", "menisk", 0.5, false],
    ["menisk", "menisk", 0.5, false],
    ["menisk explain -- npx tsc --noEmit", "menisk", 0.5, false],
    ["$HOME/.local/bin/menisk status", "menisk", 0.5, false],
    ["~/.local/bin/menisk history --days 2", "menisk", 0.5, false],
    ["cd /x && menisk status", "menisk", 0.5, false],
    // `run` starts a command, which keeps its own rule; a Menisk command beside a heavy one is not light.
    ["menisk run -- npx tsc --noEmit", "other", 4, false],
    ["menisk status && npx tsc --noEmit", "type-check", 4, false],
    ["menisk status; npx jest", "tests", 4, false],
    ["menisk status | npx jest", "tests", 4, false],
    ["menisk status | npx vue-tsc", "other", 4, false],
    ["menisk status && npx vue-tsc", "other", 4, false],
    ["notmenisk status", "other", 4, false],
    ["npx tsc --version", "question", 0.5, false],
    ["npx jest --listTests a|b", "question", 0.5, false],
    ["npx jest --clearCache", "question", 0.5, false],
    ["npx tsc -v", "question", 0.5, false],
    ["npx tsc --init", "question", 0.5, false],
    ["pnpm exec vitest list src", "question", 0.5, false],
    ["npx playwright install chromium", "question", 0.5, false],
    ["npx playwright show-report", "question", 0.5, false],
    ["pnpm ls vitest", "question", 0.5, false],
    ["npm install --dry-run", "question", 0.5, false],
    ["bun scripts/backfill.ts --dry-run", "other", 4, false],
    ["npx vitest run list", "tests", 4, false],
    ["bash -c npx tsc --version; npx tsc --noEmit", "type-check", 4, false],
    ["npx tsc --noEmit --versions", "type-check", 4, false],
    ["node_modules/.bin/eslint src/a.tsx --max-warnings 0", "lint of named files", 3, false],
    ["npx eslint src/a.js", "lint of named files", 3, false],
    ["npx oxlint src/a.ts", "lint of named files", 3, false],
    ["npx eslint src", "lint", 4, false],
    ["npx eslint -c eslint.strict.mjs", "lint", 4, false],
    ["npx eslint --config eslint.strict.mjs", "lint", 4, false],
    ["npx eslint --config eslint.strict.mjs src/a.js", "lint of named files", 3, false],
    ["npx eslint src --ext .ts,.tsx", "lint", 4, false],
    ["pnpm lint", "lint", 4, false],
    ["bash -c npx eslint src/a.ts | tail", "lint", 4, false],
    ["pnpm add -D eslint", "install", 4, false],
    ["pnpm --filter app add @biomejs/biome", "install", 4, false],
    ["npm i oxlint", "install", 4, false],
    ["pnpm -w remove eslint", "install", 4, false],
    ["pnpm --filter eslint-rules build", "build", 4, false],
    ["pnpm run build:lint", "build", 4, false],
    ["npx tsc --noEmit -p tsconfig.build.json", "type-check", 4, false],
    ["npx tsc -p tsconfig.build.json", "compile", 4, false],
    ["npx tsc --noEmit false", "compile", 4, false],
    ["env NODE_OPTIONS=--max-old-space-size=8192 npx tsc --noEmit", "type-check", 4, false],
    ["npx eslint src/build", "lint", 4, false],
    ["bun test src/build/a.test.ts", "bun test", 0.5, false],
    ["npx vitest run src/a.test.ts", "tests of named files", 0.5, false],
    ["npx jest -c jest.config.ts src/a.spec.tsx", "tests of named files", 0.5, false],
    ["pnpm test src/a.test.ts", "tests of named files", 0.5, false],
    ["npx vitest run src/a.test.mjs", "tests of named files", 0.5, false],
    ["npx vitest run src/a.test.cjs src/b.test.cts", "tests of named files", 0.5, false],
    ["npx vitest run src/a.test.cts", "tests of named files", 0.5, false],
    ["npx vitest run src/a.test.mts", "tests of named files", 0.5, false],
    ["npx vitest run src/**/*.test.js", "tests", 4, false],
    ["npx vitest run src/{a,b}.test.js", "tests", 4, false],
    ["npx vitest run src/a.test.ts src/**", "tests", 4, false],
    ["npx jest src/a.spec.jsx", "tests of named files", 0.5, false],
    ["npm run test:unit -- src/a.test.ts", "tests of named files", 0.5, false],
    ["pnpm test src", "tests", 4, false],
    ["npx vitest run $f", "tests", 4, false],
    ["npx vitest run", "tests", 4, false],
    ["npx vitest run src", "tests", 4, false],
    ["npx jest src/a.ts", "tests", 4, false],
    ["node_modules/.bin/playwright test", "tests", 4, false],
    ["npx biome check src", "biome", 0.5, false],
    ["bash -c npx biome check src 2>&1 | tail", "biome", 0.5, false],
    ["bash -c cd app && npx biome check src", "biome", 0.5, false],
    ["bash -c cd app; npx biome check src |& tail", "biome", 0.5, false],
    ["/anywhere/.bun/bin/bun test a.test.ts", "bun test", 0.5, false],
    // Biome beside a heavy command does not make it light.
    ["bash -c npx biome check src && npx tsc --noEmit", "type-check", 4, false],
    ["bun test tests/a.test.ts", "bun test", 0.5, false],
    ["bun --no-env-file test tests/a.test.ts", "bun test", 0.5, false],
    ["bun test tests/typecheck.test.ts", "bun test", 0.5, false],
    ["dotenv -- bun test tests/a.test.ts", "bun test", 0.5, false],
    ["npm run typecheck", "type-check", 4, false],
    ["pnpm type-check", "type-check", 4, false],
    ["npx tsc --noEmit", "type-check", 4, false],
    ["npx tsgo", "compile", 4, false],
    ["npx -p typescript tsc --noEmit", "type-check", 4, false],
    ["pnpm --filter app type-check", "type-check", 4, false],
    ["bash -c cd app && pnpm type-check", "type-check", 4, false],
    // A shell reads a line of its own: the rules read the words of the line, `env` in a shell line is not seen through.
    ["bash -c env A=1 npx tsc", "other", 4, false],
    // The name of a check in another word does not make a check.
    ["npx vitest run src/lint", "tests", 4, false],
    ["npx vitest run src/typecheck src/tsc --noEmit", "tests", 4, false],
    ["pnpm test:unit lint", "tests", 4, false],
    ["bun scripts/lint-prod-db.ts", "other", 4, false],
    ["bun scripts/lint", "other", 4, false],
    ["pnpm lint-prod-db", "other", 4, false],
    ["pnpm lint:prod-db", "other", 4, false],
    ["pnpm typecheck-report", "other", 4, false],
    ["bun scripts/biome-report.ts", "other", 4, false],
    ["bun scripts/deploy.ts -c lint", "other", 4, false],
    ["pnpm --filter lint exec deploy", "other", 4, false],
    ["npx -p eslint deploy a.ts", "other", 4, false],
    ["npx eslint src/test", "lint", 4, false],
    ["npx tsc --noEmit -p tsconfig.test.json", "type-check", 4, false],
    ["bash -c npm run typecheck; echo $?", "type-check", 4, false],
    ["pnpm install --frozen-lockfile", "install", 4, false],
    ["corepack pnpm@10.12.4 install", "install", 4, false],
    ["npm ci", "install", 4, false],
    // A manager named as the value of an option does not hide the verb, whatever follows it.
    ["npm --prefix npm -y ci", "install", 4, false],
    ["pnpm --dir ./x.pnpm --silent add a", "install", 4, false],
    ["yarn -npm -s add a", "install", 4, false],
    ["yarn --use-npm app add a", "install", 4, false],
    ["pnpm --filter app build", "build", 4, false],
    ["node scripts/generate.ts", "other", 4, false],
    // An option of a runner that takes a value is passed over with it, each runner its own.
    ["npm -w app test", "tests", 4, false],
    ["npm --workspace app test", "tests", 4, false],
    ["npm -w app run lint", "lint", 4, false],
    ["npm -w app run typecheck", "type-check", 4, false],
    ["npm -w test run build", "build", 4, false],
    ["npm -w lint run start", "other", 4, false],
    ["npm --silent -w a run test", "tests", 4, false],
    ["npm run -w app test", "tests", 4, false],
    ["npx -w app jest", "tests", 4, false],
    ["pnpm -w test", "tests", 4, false],
    ["pnpm -w lint", "lint", 4, false],
    ["pnpm --dir app test", "tests", 4, false],
    ["yarn --cwd app test", "tests", 4, false],
    ["bun --cwd app run test", "tests", 4, false],
    ["npm --prefix app test", "tests", 4, false],
    ["cd x; npm -w app test", "tests", 4, false],
    ["bash -c npm -w app test", "tests", 4, false],
    ["yarn workspace app test", "tests", 4, false],
    ["yarn workspace a lint", "lint", 4, false],
    ["yarn workspace app build", "build", 4, false],
    ["yarn workspace app add eslint", "install", 4, false],
    ["yarn workspace app vitest run src/a.test.ts", "tests of named files", 0.5, false],
    ["yarn workspace app start", "other", 4, false],
    ["yarn workspace test start", "other", 4, false],
    // Past an option whose value is the next word, bun runs the script `test`; with `=`, its own test runner.
    ["bun --filter app test --bail", "tests", 4, false],
    ["bun -F app test --bail", "tests", 4, false],
    ["bun --cwd app test --bail", "tests", 4, false],
    ["bun --cwd packages/app --bun test", "tests", 4, false],
    ["bun --cwd=app --filter app test", "tests", 4, false],
    ["bun --filter=app test --bail", "bun test", 0.5, false],
    ["bun --cwd=app test --bail", "bun test", 0.5, false],
    ["bun --filter=app --silent test --bail", "bun test", 0.5, false],
    ["bun --define=a+b test --bail", "bun test", 0.5, false],
    // A script of a workspace, whatever its name: no word after `run` is a verb of the manager.
    ["npm -w app run ci", "other", 4, false],
    ["pnpm --filter app run ci", "other", 4, false],
    ["pnpm --filter app run update", "other", 4, false],
    ["yarn workspace app run rebuild", "other", 4, false],
    ["npm --workspace=app run ci", "other", 4, false],
    ["npm --silent run ci", "other", 4, false],
    ["npm --silent run add", "other", 4, false],
    // Nor is the argument of a script, after an option that holds its value.
    ["pnpm --filter app migrate up", "other", 4, false],
    ["pnpm --filter=app migrate up", "other", 4, false],
    ["yarn workspace api migrate up", "other", 4, false],
    ["npm -w app test add", "tests", 4, false],
    ["pnpm --filter app test add --dry-run", "tests", 4, false],
    ["npm --loglevel silent ci", "install", 4, false],
    // A program of a package run by node is that program.
    ["node node_modules/jest/bin/jest.js", "tests", 4, false],
    ["node node_modules/.bin/jest src/a.test.ts", "tests of named files", 0.5, false],
    ["node node_modules/typescript/bin/tsc --noEmit", "type-check", 4, false],
    ["node -r x node_modules/.bin/eslint .", "lint", 4, false],
    ["node scripts/jest.js", "other", 4, false],
    // A package may hold a program named as a tool of another language.
    ["node node_modules/x/bin/pytest.js", "other", 4, false],
    ["node build.js node_modules/.bin/jest", "other", 4, false],
  ] as const)("%s", (line, className, cost, kept) => {
    const normal = NormalLine.of(line.split(" "));
    const { rule: found } = ruleFor(normal, [], place());
    expect([found.class, found.cost, keepsPass(found, normal)]).toEqual([className, cost, kept]);
  });
});

describe("a light command", () => {
  const IN_A_SHELL = ["npx tsc --version", "npx biome check src", "bun test tests/a.test.ts"];
  /** What a shell starts is never one of these: its line is not read so far. */
  const OUT_OF_A_SHELL = ["menisk status", "npx vitest run src/a.test.ts"];
  const EVERY_LIGHT = [...IN_A_SHELL, ...OUT_OF_A_SHELL];
  const costOf = (words: string[]) => ruleFor(NormalLine.of(words), [], place()).rule.cost;

  test("every light rule is tried here", () => {
    const tried = EVERY_LIGHT.map((line) => classOf(line, [], place()));
    const light = DEFAULT_RULES.filter(({ cost }) => cost === LIGHT).map((one) => one.class);
    expect(new Set(tried)).toEqual(new Set(light));
  });

  test.each(OUT_OF_A_SHELL)("is not known behind a shell: %s", (line) => {
    expect(costOf(line.split(" "))).toBe(LIGHT);
    expect(costOf(["sh", "-c", line])).toBe(ANY_COMMAND.cost);
    // A word after the line is an argument of the shell, not a file that the command names.
    expect(costOf(["sh", "-c", line, "sh", "src/a.test.ts"])).toBe(ANY_COMMAND.cost);
  });

  test.each(IN_A_SHELL)("is still known in a shell that only redirects or pipes: %s", (line) => {
    for (const alone of [line, `${line} 2>&1 | tail`, `${line} |& tail`, `${line} &> out.txt`]) {
      expect([alone, costOf(["sh", "-c", alone])]).toEqual([alone, LIGHT]);
    }
  });

  test.each(EVERY_LIGHT)("beside a command no rule knows, is priced as that: %s", (line) => {
    for (const beside of ["&&", "||", ";", "&", "\n"]) {
      for (const both of [`${line} ${beside} npx vue-tsc`, `npx vue-tsc ${beside} ${line}`]) {
        expect([both, costOf(["sh", "-c", both])]).toEqual([both, ANY_COMMAND.cost]);
      }
    }
  });
});

describe("a very long line of a package manager", () => {
  /** Enough words for the engine of the expressions to give up on a rule that reads them again from each manager. */
  const REPEATS = 32_000;

  // An engine that gives up answers no match: the line would be an install, and no clock is needed to see it.
  test.each(["npm -a ", "npm -a x.npm -a ", "-npm "])(
    "is read to its end: `%s` over and over",
    (words) => {
      expect(classOf(`npm ci ${words.repeat(REPEATS)}--dry-run`, [], place())).toBe("question");
    },
  );
});

describe("the rules of the machine", () => {
  test("come before the general ones, in their order", () => {
    const rules = [
      rule({ class: "first", match: /fast/ }),
      rule({ class: "second", match: /typecheck/ }),
    ];
    expect(classOf("bun run typecheck:fast", rules, place())).toBe("first");
    expect(classOf("bun run typecheck", rules, place())).toBe("second");
    expect(classOf("bun run lint", rules, place())).toBe("lint");
  });

  test("a repository is recognised by what it holds", () => {
    const rules = [rule({ class: "large", match: /type-check/, repositoryHas: "apps/large" })];
    const large = place({ holds: ["apps/large"] });
    expect(classOf("pnpm type-check", rules, large)).toBe("large");
    expect(classOf("pnpm type-check", rules, place())).toBe("type-check");
  });

  describe("a rule may name the folders it is about", () => {
    const rules = [rule({ class: "named", match: /type-check/, folder: /^(apps\/x\/)?$/ })];
    const classIn = (folder: string) => classOf("pnpm type-check", rules, place({ folder }));

    test.each([
      ["", "named"],
      ["apps/x/", "named"],
      ["tools/y/", "type-check"],
      ["apps/x/src/", "type-check"],
    ])("in `%s`", (folder, expected) => {
      expect(classIn(folder)).toBe(expected);
    });

    test("never outside a repository, where the folder is a whole path", () => {
      const outside = place({ repository: undefined, folder: "/home/x/apps/x" });
      const anywhere = [rule({ class: "named", match: /type-check/, folder: /apps\/x$/ })];
      expect(classOf("pnpm type-check", anywhere, outside)).toBe("type-check");
    });

    test("beside the other conditions, which must hold too", () => {
      const both = [
        rule({ class: "both", match: /type-check/, folder: /^$/, repositoryHas: "apps/x" }),
      ];
      expect(classOf("pnpm type-check", both, place({ holds: ["apps/x"] }))).toBe("both");
      expect(classOf("pnpm type-check", both, place())).toBe("type-check");
    });
  });

  test("a script is not a folder of the same name", () => {
    const found = classOf("pnpm test src/a.test.ts", [], place({ folders: ["test"] }));
    expect(found).toBe("tests of named files");
  });

  test("a rule may ask for named files", () => {
    const rules = [rule({ class: "named", match: /check/, onlyFiles: /\.ts$/ })];
    expect(classOf("check src/a.ts", rules, place())).toBe("named");
    expect(classOf("check src", rules, place())).toBe("other");
  });
});

describe("isRefused", () => {
  test.each([
    [undefined, false, false],
    ["unless-allowed", false, true],
    ["unless-allowed", true, false],
    ["always", false, true],
    ["always", true, true],
  ] as const)("refused %s, allowed %p: %p", (refused, allowed, expected) => {
    expect(isRefused(rule(refused ? { refused } : {}), allowed)).toBe(expected);
  });
});

test.each([
  '"$HOME/.local/bin/menisk" status',
  "~/.local/bin/menisk explain -- npx tsc --noEmit",
  "cd ~/code/app && menisk status",
])("a command of Menisk as an agent writes it is light: %s", (line) => {
  const classes = simpleCommands(line, "/work").map(
    ({ words }) => ruleFor(NormalLine.of(words), [], place()).rule.class,
  );
  expect(classes).toEqual(["menisk"]);
});

test("no general rule keeps a pass: only the person's own rules may, knowing what their check reads", () => {
  expect(DEFAULT_RULES.filter((one) => one.cached).map((one) => one.class)).toEqual([]);
});

describe("a line has two readings: as written, and the command behind its wrappers", () => {
  const classFor = (command: readonly string[], rules: Rule[] = []) =>
    ruleFor(NormalLine.of(command), rules, place()).rule.class;
  const tests = rule({ class: "tests", match: /^bun test$/, refused: "always" });
  const words = (line: string) => line.split(" ");

  test("a built in rule reads only the command: what find runs is its own, whatever find is given", () => {
    expect(classFor(words("find build -exec npx biome check {} +"))).toBe("biome");
    expect(classFor(["env", "A=x --help", "npx", "tsc"])).toBe("compile");
  });

  test("a rule of the machine that applies to the line and not to the command speaks of the wrapper, and wins", () => {
    const rules = [
      rule({ class: "tsc", match: /^npx tsc/ }),
      rule({ class: "forced", match: /^env FORCE=1 npx tsc/, refused: "always" }),
    ];
    expect(classFor(words("env FORCE=1 npx tsc"), rules)).toBe("forced");
    const own = [
      rule({ class: "e2e", match: /^env E2E=1 bun check/, cost: 9 }),
      rule({ class: "bounded", match: /^timeout \d+ bun x/, refused: "always" }),
    ];
    expect(classFor(words("env E2E=1 bun check"), own)).toBe("e2e");
    expect(classFor(words("timeout 60 bun x"), own)).toBe("bounded");
    const chosen = (line: string) => ruleFor(NormalLine.of(words(line)), own, place()).ofWrapper;
    expect([chosen("env E2E=1 bun check"), chosen("env A=1 npx tsc")]).toEqual([true, false]);
  });

  const ALWAYS = { refused: "always" } as const;
  const UNLESS_ALLOWED = { refused: "unless-allowed" } as const;
  const LETS_RUN = {};
  test.each([
    { ofCommand: ALWAYS, ofWrapper: LETS_RUN, decides: "deploy" },
    { ofCommand: ALWAYS, ofWrapper: UNLESS_ALLOWED, decides: "deploy" },
    { ofCommand: ALWAYS, ofWrapper: ALWAYS, decides: "bounded" },
    { ofCommand: UNLESS_ALLOWED, ofWrapper: LETS_RUN, decides: "deploy" },
    { ofCommand: UNLESS_ALLOWED, ofWrapper: UNLESS_ALLOWED, decides: "bounded" },
    { ofCommand: UNLESS_ALLOWED, ofWrapper: ALWAYS, decides: "bounded" },
    { ofCommand: LETS_RUN, ofWrapper: UNLESS_ALLOWED, decides: "bounded" },
    { ofCommand: LETS_RUN, ofWrapper: LETS_RUN, decides: "bounded" },
  ])(
    "neither reading lifts a refusal, whatever the order of the file: $ofCommand, $ofWrapper, $decides",
    ({ ofCommand, ofWrapper, decides }) => {
      const rules = [
        rule({ class: "deploy", match: /^npx deploy/, ...ofCommand }),
        rule({ class: "bounded", match: /^timeout /, ...ofWrapper }),
      ];
      for (const given of [rules, rules.toReversed()])
        expect(classFor(words("timeout 60 npx deploy"), given)).toBe(decides);
    },
  );

  test("a rule that applies to both readings speaks of no wrapper: the order of the rules decides on the command", () => {
    expect(classFor(words("nice bun test"), [tests, rule({ class: "any", match: /./ })])).toBe(
      "tests",
    );
  });
});
