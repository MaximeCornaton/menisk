/**
 * The tools Menisk knows by their words, as data: what of each is heavy, what only asks and what stays. From this table
 * come the programs the hook hears, the rules of the tools, their rows in the guides and the cases of the tests; the one
 * reader of it is `tool-reading.ts`. A tool that is not here is a rule of the person (`rules.json`).
 */

/** The heavy classes, the one that wins first: a line of several goals is of the first of them that it holds. */
export const HEAVY_CLASSES = ["tests", "build", "compile", "type-check", "lint"] as const;
export type HeavyClass = (typeof HEAVY_CLASSES)[number];

export interface Tool {
  /** The names of its program, wherever it is installed. */
  programs: readonly string[];
  /** The language it is listed under in the guides. */
  language: string;
  /** A program of JavaScript whose classes and questions the expressions of `default-rules.ts` say. */
  general?: true;
  /**
   * GB of a heavy line before it is measured; a tool without it has the figure of its class. Measured on 29 Dec 2026 (4
   * cores, Linux, three real projects per language): the clean peak of the middle project for the heaviest of the
   * measured verbs, rounded up to a half, and never under 1, since the hook lets a light line pass, so none of its runs
   * would be measured.
   */
  cost?: number;
  /** The words that are heavy, by class: verbs, tasks, or an option such as `--test`. */
  heavy?: Partial<Record<HeavyClass, readonly string[]>>;
  /** The class of the program with no heavy word: of any line of it, or of one with no task when it has heavy words. */
  bare?: HeavyClass;
  /** Options whose value is the next word, which is then neither a task nor a file to run. */
  valued?: readonly string[];
  /** Those whose value is a text for the tool, spaces included, as `-k`: they need no place in `valued`. */
  texts?: readonly string[];
  /** Options whose values are targets, as are the words after them (`cmake --build b --target clean`). */
  targetOptions?: readonly string[];
  /** Targets that load nothing: a line with no other is light. */
  idle?: readonly string[];
  /**
   * Words that make the line a question, which runs no test and builds nothing kept. A word that starts with `-` is an
   * option, any other a task.
   */
  questions?: readonly string[];
  /** Words that make it a thing that stays, read as `questions`: it would hold a place until its limit. */
  stays?: readonly string[];
  /** Every word that is not an option is a task (`mvn clean test`), and not the first one only. */
  every?: true;
  /** Tasks that have tasks of their own: the word after one is read as a task too. */
  grouping?: readonly string[];
  /** The part of a word that names the task, as `test` of `:app:test`. */
  task?: (word: string) => string;
  /** What may follow a heavy word in the name of a variant of it, as `Debug` in `assembleDebug`. */
  variant?: RegExp;
  /** Letters of options may be written together, as `-kn` of `make`. */
  clusters?: true;
  /** An option that starts with a slash and is no path, as `/p:` of MSBuild. */
  slashOption?: RegExp;
  /**
   * How the name of a test file ends: a run on such files alone is light. An option the table does not know takes no
   * value, so a file that is the value of one reads as named.
   */
  named?: RegExp;
}

/** The programs of JavaScript that the expressions of `default-rules.ts` name too, written here once. */
export const JS = {
  /** What starts a script or a program of `node_modules`. */
  runners: ["npm", "npx", "pnpm", "yarn", "bun", "bunx", "corepack"],
  /** The words that may stand between a runner and what it starts. */
  runVerbs: ["run", "exec", "dlx", "x"],
  /** The options of a runner whose value is the next word. */
  runnerValued: ["--filter", "-F", "--package", "-p"],
  /** Those of one runner alone: `-w` of pnpm, for one, takes none. */
  ownValued: new Map<string, readonly string[]>([["npm", ["-w", "--workspace"]]]),
  typeCheckers: ["tsc", "tsgo"],
  linters: ["eslint", "oxlint"],
  biome: "biome",
  vitest: "vitest",
  jest: "jest",
  playwright: "playwright",
} as const;
const HELP = ["-h", "--help"];
const HELP_AND_VERSION = [...HELP, "--version"];
/** The last part of `:app:test` or `quarkus:dev`. */
const lastPart = (word: string) => word.slice(word.lastIndexOf(":") + 1);
/** The task of `web#build`. */
const afterHash = (word: string) => word.slice(word.indexOf("#") + 1);

/** Up to a node id (`::test_x`), past which nothing is read: a try must not run to the end of a long word. */
const PYTHON_TEST_FILE = /(?:^|\/)(?:test_[^/]*|[^/]*_test)\.py(?:$|::)/;
const WATCH_SHORT = ["--watch", "-w"];
const WATCH_ALL = ["--watch", "--watchAll"];
const TEST_NAME = ["-t", "--testNamePattern"];
const TYPE_CHECK_TASKS = ["type-check", "typecheck", "check-types"];

export const TOOLS: readonly Tool[] = [
  // The programs of JavaScript the general expressions know, and what of them stays.
  { programs: JS.typeCheckers, language: "JavaScript", general: true, stays: WATCH_SHORT },
  {
    programs: [JS.vitest],
    language: "JavaScript",
    general: true,
    texts: TEST_NAME,
    valued: [
      ...["-p", "--project", "-c", "--config", "-r", "--root", "--dir", "--reporter"],
      ...["--environment", "--pool", "--mode"],
    ],
    stays: [...WATCH_SHORT, "--ui", "watch", "dev"],
  },
  {
    programs: [JS.jest],
    language: "JavaScript",
    general: true,
    texts: TEST_NAME,
    stays: WATCH_ALL,
  },
  {
    programs: [JS.playwright],
    language: "JavaScript",
    general: true,
    texts: ["-g", "--grep"],
    stays: ["--ui"],
  },
  { programs: [...JS.linters, JS.biome], language: "JavaScript", general: true },
  {
    programs: JS.runners,
    language: "JavaScript",
    general: true,
    stays: WATCH_ALL,
  },
  {
    programs: ["node"],
    language: "JavaScript",
    heavy: { tests: ["--test"] },
    texts: ["--test-name-pattern", "--test-skip-pattern"],
    valued: [
      ...["-r", "--require", "--import", "--loader", "--experimental-loader", "--env-file"],
      ...["--env-file-if-exists", "-e", "--eval", "-p", "--test-reporter"],
      ...["--test-reporter-destination", "--test-concurrency", "--test-timeout"],
    ],
    questions: [...HELP_AND_VERSION, "-v"],
    stays: ["--watch", "--inspect-brk"],
    named: /\.(?:test|spec)\.[cm]?[jt]sx?$/,
  },
  {
    programs: ["webpack"],
    language: "JavaScript",
    bare: "build",
    valued: ["-c", "--config", "--mode", "--env"],
    questions: [
      ...HELP_AND_VERSION,
      "-v",
      "help",
      "h",
      "version",
      "v",
      "info",
      "i",
      "configtest",
      "t",
    ],
    stays: [...WATCH_SHORT, "serve", "server", "s", "watch", "w"],
  },
  {
    programs: ["vite"],
    language: "JavaScript",
    heavy: { build: ["build"] },
    valued: ["-c", "--config", "--mode", "-m"],
    questions: [...HELP_AND_VERSION, "-v"],
    stays: WATCH_SHORT,
  },
  {
    programs: ["next"],
    language: "JavaScript",
    heavy: { build: ["build"], lint: ["lint"] },
    questions: [...HELP_AND_VERSION, "-v"],
  },
  {
    programs: ["turbo"],
    language: "JavaScript",
    heavy: { tests: ["test"], build: ["build"], "type-check": TYPE_CHECK_TASKS, lint: ["lint"] },
    valued: ["--filter", "-F", "--concurrency", "--output-logs"],
    questions: [...HELP_AND_VERSION, "--dry", "--dry-run", "--graph"],
    stays: ["--watch", "watch"],
    every: true,
    task: afterHash,
    variant: /^:/,
  },
  {
    programs: ["pytest"],
    language: "Python",
    cost: 1,
    bare: "tests",
    texts: ["-k", "-m", "-o"],
    valued: [
      ...["-p", "-c", "-n", "-W", "--deselect", "--ignore", "--ignore-glob", "--rootdir"],
      ...["--confcutdir", "--tb", "--maxfail", "--durations", "--junitxml", "--color"],
    ],
    questions: [
      ...[...HELP_AND_VERSION, "-V", "--co", "--collect-only", "--collectonly"],
      ...["--fixtures", "--funcargs", "--fixtures-per-test", "--markers", "--setup-plan"],
    ],
    stays: ["-f", "--looponfail", "--pdb", "--trace"],
    named: PYTHON_TEST_FILE,
  },
  {
    programs: ["unittest"],
    language: "Python",
    bare: "tests",
    texts: ["-k"],
    valued: ["-s", "-p", "-t", "--durations"],
    questions: HELP,
    named: PYTHON_TEST_FILE,
  },
  {
    programs: ["manage.py"],
    language: "Python",
    heavy: { tests: ["test"] },
    texts: ["-k", "--tag"],
    valued: ["--settings", "--exclude-tag"],
    questions: HELP,
  },
  {
    programs: ["mypy"],
    language: "Python",
    cost: 1,
    bare: "type-check",
    questions: [...HELP_AND_VERSION, "-V"],
  },
  {
    programs: ["pyright"],
    language: "Python",
    bare: "type-check",
    questions: HELP_AND_VERSION,
    stays: WATCH_SHORT,
  },
  {
    programs: ["cargo"],
    language: "Rust",
    cost: 2,
    heavy: {
      tests: ["test", "t", "nextest", "bench"],
      build: ["build", "b"],
      compile: ["check", "c", "clippy", "doc", "d", "install"],
    },
    // Before the verb only: after it no word is a task.
    valued: ["--color", "--config", "-Z"],
    texts: ["-F", "--features", "--skip"],
    grouping: ["nextest"],
    questions: [...HELP_AND_VERSION, "-V", "--list", "show-config"],
  },
  {
    programs: ["go"],
    language: "Go",
    cost: 2.5,
    heavy: { tests: ["test"], build: ["build"], compile: ["vet", "install"] },
    texts: ["-run", "-skip", "-tags", "-ldflags", "-gcflags"],
    questions: [...HELP, "-help", "-n", "-list", "--list"],
    stays: ["-fuzz"],
  },
  {
    programs: ["mvn", "mvnw"],
    language: "Java",
    cost: 3,
    heavy: {
      tests: ["test", "verify", "integration-test", "install", "deploy"],
      compile: ["compile", "test-compile", "package"],
    },
    texts: ["-D"],
    valued: [
      ...["-pl", "--projects", "-T", "--threads", "-P", "--activate-profiles"],
      ...["-f", "--file", "-s", "--settings", "--define", "-l", "--log-file"],
    ],
    questions: [...HELP_AND_VERSION, "-v"],
    stays: ["run", "dev", "run-war", "run-exploded"],
    every: true,
    task: lastPart,
  },
  {
    programs: ["gradle", "gradlew"],
    language: "Java",
    cost: 4.5,
    heavy: {
      tests: ["test", "check", "connected", "integrationTest"],
      build: ["build"],
      compile: ["assemble", "compile", "jar", "bootJar", "war", "bootWar", "bundle"],
    },
    texts: ["--tests", "-D", "-P"],
    valued: [
      ...["-p", "--project-dir", "-I", "--init-script", "-x", "--exclude-task", "--task"],
      ...["--max-workers", "--console", "--configuration", "--dependency", "--group", "--variant"],
    ],
    questions: [...HELP_AND_VERSION, "-?", "-v", "-m", "--dry-run", "buildEnvironment"],
    stays: ["-t", "--continuous", "--debug-jvm", "bootRun", "run", "quarkusDev"],
    every: true,
    task: lastPart,
    variant: /^[A-Z]/,
  },
  {
    programs: ["dotnet"],
    language: ".NET",
    cost: 1.5,
    heavy: { tests: ["test"], build: ["build"], compile: ["publish", "pack"] },
    texts: ["--filter", "--collect"],
    questions: [...HELP_AND_VERSION, "-?", "--info", "--list-tests", "-t"],
    slashOption: /^\/(?:[A-Za-z]+:|(?:m|nologo)$)/,
  },
  {
    programs: ["swift"],
    language: "Swift",
    cost: 1,
    heavy: { tests: ["test"], build: ["build"] },
    texts: ["--filter", "--skip"],
    valued: ["-c", "--configuration", "--product", "--target"],
    questions: [
      ...[...HELP_AND_VERSION, "-help", "--show-bin-path", "--show-codecov-path"],
      ...["--list-tests", "-l", "list"],
    ],
    every: true,
  },
  {
    programs: ["make"],
    language: "C, C++",
    cost: 3,
    heavy: {
      tests: ["test", "check"],
      build: ["build"],
      compile: ["all"],
      "type-check": TYPE_CHECK_TASKS,
      lint: ["lint"],
    },
    bare: "compile",
    valued: ["-f", "--file", "--makefile", "-C", "--directory", "-I", "-o", "-W"],
    questions: [
      ...[...HELP_AND_VERSION, "-v", "-n", "--just-print", "--dry-run", "--recon"],
      ...["-q", "--question", "-p", "--print-data-base"],
    ],
    every: true,
    clusters: true,
  },
  {
    programs: ["cmake"],
    language: "C, C++",
    cost: 2.5,
    heavy: { compile: ["--build"] },
    targetOptions: ["--target", "-t"],
    idle: ["clean", "help"],
    questions: [...HELP_AND_VERSION, "--list-presets"],
  },
  {
    programs: ["ctest"],
    language: "C, C++",
    bare: "tests",
    texts: ["-R", "-E", "-L", "-LE"],
    questions: [
      ...[...HELP_AND_VERSION, "-N", "--show-only", "--print-labels"],
      ...["--help-full", "--list-presets"],
    ],
  },
];
