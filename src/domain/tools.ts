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
  /** A program of JavaScript whose classes the expressions of `default-rules.ts` say: only what stays is read here. */
  general?: true;
  /** The words that are heavy, by class: verbs, tasks, or an option such as `--test`. */
  heavy?: Partial<Record<HeavyClass, readonly string[]>>;
  /** The class of the program with no heavy word: of any line of it, or of one with no task when it has heavy words. */
  bare?: HeavyClass;
  /** Options whose value is the next word, which is then no verb. */
  valued?: readonly string[];
  /** Words that make the line a question: it runs no program of the repository. */
  questions?: readonly string[];
  /** Words that make it a thing that stays: it would hold a place until its limit. */
  stays?: readonly string[];
  /** Verbs that stay unless an option of `stays` is turned off. */
  watches?: readonly string[];
  /** Every word that is not an option is a task (`mvn clean test`), and not the first one only. */
  every?: true;
  /** Verbs after which the task stands (`turbo run build`). */
  through?: readonly string[];
  /** Options whose values are tasks, as are the words after them (`nx run-many -t test`). */
  taskOptions?: readonly string[];
  /** The part of a word that names the task, as `test` of `:app:test`. */
  task?: (word: string) => string;
  /** What may follow a heavy word in the name of a variant of it, as `Debug` in `assembleDebug`. */
  variant?: RegExp;
  /** Letters of options may be written together, as `-kn` of `make`. */
  clusters?: true;
  /** How the name of a test file ends: a run on such files alone is light. */
  named?: RegExp;
  /** An argument that means all of them, which is no filter. */
  whole?: RegExp;
}

/** The programs of JavaScript that the expressions of `default-rules.ts` name too, written here once. */
export const JS = {
  /** What starts a script or a program of `node_modules`. */
  runners: ["npm", "npx", "pnpm", "yarn", "bun", "bunx", "corepack"],
  typeCheckers: ["tsc", "tsgo"],
  linters: ["eslint", "oxlint"],
  biome: "biome",
  vitest: "vitest",
  jest: "jest",
  playwright: "playwright",
} as const;
const HELP = ["-h", "--help"];
const HELP_AND_VERSION = [...HELP, "--version"];
/** The last part of `:app:test` or `surefire:test`. */
const lastPart = (word: string) => word.slice(word.lastIndexOf(":") + 1);
/** The target of `app:test` or `app:test:production`. */
const targetOf = (word: string) => word.split(":")[1] ?? word;
/** The task of `web#build`. */
const afterHash = (word: string) => word.slice(word.indexOf("#") + 1);

const PYTHON_TEST_FILE = /(?:^|\/)(?:test_[^/]*|[^/]*_test)\.py(?:::.*)?$/;
const WATCH = ["--watch"];
const TYPE_CHECK_TASKS = ["type-check", "typecheck", "check-types"];

export const TOOLS: readonly Tool[] = [
  // The programs of JavaScript the general expressions know, and what of them stays.
  { programs: JS.typeCheckers, language: "JavaScript", general: true, stays: ["--watch", "-w"] },
  {
    programs: [JS.vitest],
    language: "JavaScript",
    general: true,
    stays: ["--watch", "-w", "--ui", "watch", "dev"],
  },
  { programs: [JS.jest], language: "JavaScript", general: true, stays: ["--watch", "--watchAll"] },
  { programs: [JS.playwright], language: "JavaScript", general: true, stays: ["--ui"] },
  { programs: [...JS.linters, JS.biome], language: "JavaScript", general: true, stays: WATCH },
  {
    programs: JS.runners,
    language: "JavaScript",
    general: true,
    stays: ["--watch", "--watchAll"],
  },
  {
    programs: ["node"],
    language: "JavaScript",
    heavy: { tests: ["--test"] },
    valued: ["-r", "--require", "--import", "--loader", "--env-file", "-e", "--eval", "-p"],
    questions: [...HELP_AND_VERSION, "-v"],
    stays: WATCH,
    named: /\.(?:test|spec)\.[cm]?[jt]sx?$/,
  },
  {
    programs: ["webpack"],
    language: "JavaScript",
    bare: "build",
    questions: [...HELP_AND_VERSION, "-v", "help", "version", "info", "configtest"],
    stays: ["--watch", "-w", "serve", "server", "watch"],
  },
  {
    programs: ["vite"],
    language: "JavaScript",
    heavy: { build: ["build"] },
    valued: ["-c", "--config", "--mode", "-m"],
    questions: [...HELP_AND_VERSION, "-v"],
    stays: ["--watch", "-w"],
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
    through: ["run"],
    task: afterHash,
    variant: /^:/,
  },
  {
    programs: ["nx"],
    language: "JavaScript",
    heavy: {
      tests: ["test", "e2e"],
      build: ["build"],
      "type-check": TYPE_CHECK_TASKS,
      lint: ["lint"],
    },
    valued: ["-p", "--projects", "--exclude", "--parallel", "-c", "--configuration"],
    questions: [...HELP_AND_VERSION, "--dry-run", "--graph"],
    stays: ["--watch", "watch"],
    through: ["run"],
    taskOptions: ["-t", "--target", "--targets"],
    task: targetOf,
  },
  {
    programs: ["ng"],
    language: "JavaScript",
    heavy: { tests: ["test", "t", "e2e", "e"], build: ["build", "b"], lint: ["lint"] },
    valued: ["-c", "--configuration"],
    questions: [...HELP_AND_VERSION, "--dry-run"],
    stays: WATCH,
    watches: ["test", "t"],
  },
  {
    programs: ["pytest"],
    language: "Python",
    bare: "tests",
    questions: [
      ...HELP_AND_VERSION,
      "-V",
      "--co",
      "--collect-only",
      "--collectonly",
      "--fixtures",
      "--funcargs",
      "--fixtures-per-test",
      "--markers",
      "--setup-plan",
    ],
    stays: ["-f", "--looponfail"],
    named: PYTHON_TEST_FILE,
  },
  {
    programs: ["unittest"],
    language: "Python",
    bare: "tests",
    questions: HELP,
    named: PYTHON_TEST_FILE,
  },
  { programs: ["manage.py"], language: "Python", heavy: { tests: ["test"] }, questions: HELP },
  { programs: ["hatch"], language: "Python", heavy: { tests: ["test"] }, questions: HELP },
  { programs: ["mypy"], language: "Python", bare: "type-check", questions: HELP_AND_VERSION },
  {
    programs: ["pyright"],
    language: "Python",
    bare: "type-check",
    questions: HELP_AND_VERSION,
    stays: ["--watch", "-w"],
  },
  {
    programs: ["cargo"],
    language: "Rust",
    heavy: {
      tests: ["test", "t", "nextest", "bench"],
      build: ["build", "b"],
      compile: ["check", "c", "clippy", "doc", "d", "install"],
    },
    valued: ["--manifest-path", "--color", "--config", "-Z", "-p", "--package", "--features"],
    questions: [...HELP_AND_VERSION, "-V", "--list"],
    stays: ["watch"],
  },
  {
    programs: ["go"],
    language: "Go",
    heavy: { tests: ["test"], build: ["build"], compile: ["vet", "install"] },
    valued: ["-C"],
    questions: [...HELP, "-help", "-n", "-list", "--list"],
    whole: /(?:^all|\.\.\.)$/,
  },
  {
    programs: ["mvn", "mvnw"],
    language: "Java",
    heavy: {
      tests: ["test", "verify", "integration-test", "install", "deploy"],
      compile: ["compile", "test-compile", "package"],
    },
    valued: [
      ...["-pl", "--projects", "-T", "--threads", "-P", "--activate-profiles"],
      ...["-f", "--file", "-s", "--settings", "-D", "--define", "-l", "--log-file"],
    ],
    questions: [...HELP_AND_VERSION, "-v"],
    every: true,
    task: lastPart,
  },
  {
    programs: ["gradle", "gradlew"],
    language: "Java",
    heavy: {
      tests: ["test", "check", "connectedCheck", "connectedAndroidTest", "integrationTest"],
      build: ["build"],
      compile: ["assemble", "compile", "jar", "bootJar", "war", "bootWar", "bundle"],
    },
    valued: [
      ...["-p", "--project-dir", "-I", "--init-script", "-x", "--exclude-task", "--tests"],
      ...["--task", "--max-workers", "--console", "-D", "-P", "--args"],
    ],
    questions: [...HELP_AND_VERSION, "-?", "-v", "-m", "--dry-run", "buildEnvironment"],
    stays: ["-t", "--continuous"],
    every: true,
    task: lastPart,
    variant: /^[A-Z]/,
  },
  {
    programs: ["dotnet"],
    language: ".NET",
    heavy: { tests: ["test"], build: ["build"], compile: ["publish", "pack"] },
    valued: ["-c", "--configuration", "-f", "--framework", "-o", "--output", "--filter"],
    questions: [...HELP_AND_VERSION, "-?", "--info", "--list-tests", "-t"],
    stays: ["watch"],
  },
  {
    programs: ["swift"],
    language: "Swift",
    heavy: { tests: ["test"], build: ["build"] },
    valued: ["-c", "--configuration", "--filter", "--product", "--target"],
    questions: [...HELP_AND_VERSION, "--show-bin-path", "--list-tests", "-l", "list"],
  },
  {
    programs: ["rspec"],
    language: "Ruby",
    bare: "tests",
    questions: [...HELP_AND_VERSION, "-v", "--dry-run", "--init"],
    named: /_spec\.rb(?:[:[][\d:\]]*)?$/,
  },
  {
    programs: ["rake"],
    language: "Ruby",
    heavy: { tests: ["test", "spec"], build: ["build"], lint: ["lint", "rubocop"] },
    bare: "tests",
    valued: ["-f", "--rakefile", "-C"],
    questions: [...HELP_AND_VERSION, "-V", "-T", "--tasks", "-P", "-D", "-W", "-n", "--dry-run"],
    every: true,
    variant: /^:/,
  },
  {
    programs: ["rails"],
    language: "Ruby",
    heavy: { tests: ["test", "t"] },
    questions: HELP_AND_VERSION,
    variant: /^:/,
    named: /_test\.rb(?::\d+)*$/,
  },
  {
    programs: ["make"],
    language: "C, C++",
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
    heavy: { compile: ["--build"] },
    valued: ["-S", "-B", "-G", "-D", "--config", "--target", "-t", "-j", "--parallel"],
    questions: HELP_AND_VERSION,
  },
  {
    programs: ["ctest"],
    language: "C, C++",
    bare: "tests",
    questions: [...HELP_AND_VERSION, "-N", "--show-only", "--print-labels"],
  },
  {
    programs: ["phpunit"],
    language: "PHP",
    bare: "tests",
    questions: [...HELP_AND_VERSION, "--list-tests", "--list-suites", "--list-groups"],
    named: /Test\.php$/,
  },
];
