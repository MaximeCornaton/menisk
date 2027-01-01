/**
 * The tools Menisk knows by their words, as data: what of each is heavy, what only asks and what stays. From this table
 * come the programs the hook hears, the rules of the tools and their rows in the guides; the one reader of it is
 * `tool-reading.ts`. A tool that is not here is a rule of the person (`rules.json`).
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
  /** Its words may be a line for a shell, as after `npx -c`; those of any other tool are its own, spaces included. */
  shellLines?: true;
  /**
   * GB of a heavy line before it is measured; a tool without it has the figure of its class. Measured on 29 Dec 2026 (4
   * cores, Linux, three real projects per language, `make` on one only): for the heaviest of the measured verbs, the
   * clean peak of the middle one of the three by peak, rounded up to a half (`cargo`: 1.75, so 2). Never under the first
   * half above `QUEUE_FROM_AT_MOST` of `machine.ts`: the hook lets what is not worth queuing pass, so it would never be measured.
   */
  cost?: number;
  /** The words that are heavy, by class: verbs, tasks, or an option such as `--test`. */
  heavy?: Partial<Record<HeavyClass, readonly string[]>>;
  /** The class of the program with no heavy word: of any line of it, or of one with no task when it has heavy words. */
  bare?: HeavyClass;
  /** Options whose value is the next word, which is then neither a task nor a file to run. */
  valued?: readonly string[];
  /** Such words of one of its programs alone, by program. */
  ownValued?: ReadonlyMap<string, readonly string[]>;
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
  /** The part of a word that names the task, as `build` of `web#build`. */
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

const CODE = String.raw`\.[cm]?[jt]sx?$`;
/** The words of npm and of npx whose value is the next word. */
const NPM_VALUED = ["-w", "--workspace", "--prefix", "-C", "--cache"];
/** The options of npm and of npx whose value is a line for a shell. */
const NPM_CALL = ["-c", "--call"];

/** The verbs of a runner after which what stands is a program of a package, and never a script of the project. */
const EXEC_VERBS = ["exec", "dlx", "x"];

/** The programs of JavaScript that the expressions of `default-rules.ts` name too, written here once. */
export const JS = {
  /** What starts a script or a program of `node_modules`. */
  runners: ["npm", "npx", "pnpm", "yarn", "bun", "bunx", "corepack"],
  /** The words that may stand between a runner and what it starts. */
  runVerbs: ["run", ...EXEC_VERBS],
  execVerbs: EXEC_VERBS,
  /** The runners that start programs only: with no verb, any other may start a script of the project. */
  programRunners: ["npx", "bunx", "corepack"],
  /** The words of a runner whose value is the next word. */
  runnerValued: ["--filter", "-F", "--package", "-p"],
  /** Those of one runner alone: `-w` of pnpm, for one, takes none. */
  ownValued: new Map<string, readonly string[]>([
    ["npm", NPM_VALUED],
    ["npx", NPM_VALUED],
    ["pnpm", ["--dir", "-C"]],
    ["yarn", ["--cwd", "workspace"]],
    ["bun", ["--cwd"]],
  ]),
  /** The words of a runner that hand what follows to a shell: an option added to the line is not the program's. */
  shellWords: new Map<string, readonly string[]>([
    ["npm", NPM_CALL],
    ["npx", NPM_CALL],
    ["bun", ["exec"]],
  ]),
  /** The runners that read the options that stand after the program they start, up to a `--`. */
  readPastProgram: ["npm"],
  /** What runs a script, and the script of a package that is a program: its name is that of the program. */
  runtime: "node",
  packageScript:
    /(?:^|\/)node_modules\/(?:\.bin|(?:@[^/]+\/)?[^/.@][^/]*\/bin)\/([^/]+?)(?:\.[cm]?js)?$/,
  typeCheckers: ["tsc", "tsgo"],
  linters: ["eslint", "oxlint"],
  biome: "biome",
  vitest: "vitest",
  jest: "jest",
  playwright: "playwright",
  /** How the name of a file of JavaScript or TypeScript ends, and that of one of its tests. */
  code: CODE,
  testFile: new RegExp(String.raw`\.(?:test|spec)${CODE}`),
} as const;
/** `--help` and `--version` of any program are questions of the first expression of `default-rules.ts`. */
const HELP = ["-h"];
/** The task of `web#build`. */
const afterHash = (word: string) => word.slice(word.indexOf("#") + 1);

/** A test module of `unittest` by its dotted name, as `tests.test_a.TestA`: each part is read once. */
const PYTHON_TEST_MODULE = String.raw`^(?=(?:\w+\.)*?test_)[\w.]+$`;
/** Up to a node id (`::test_x`), past which nothing is read: a try must not run to the end of a long word. */
const PYTHON_TEST_FILE = /(?:^|\/)(?:test_[^/]*|[^/]*_test)\.py(?:$|::)/;
const WATCH_SHORT = ["--watch", "-w"];
const WATCH_ALL = ["--watch", "--watchAll"];
const TYPE_CHECK_TASKS = ["type-check", "typecheck", "check-types"];

export const TOOLS: readonly Tool[] = [
  // The programs of JavaScript the general expressions know, and what of them stays.
  { programs: JS.typeCheckers, language: "JavaScript", general: true, stays: WATCH_SHORT },
  {
    programs: [JS.vitest],
    language: "JavaScript",
    general: true,
    valued: [
      ...["-t", "--testNamePattern", "-p", "--project", "-c", "--config", "-r", "--root"],
      ...["--mode", "--workspace", "--exclude"],
    ],
    stays: [...WATCH_SHORT, "--ui", "watch", "dev"],
  },
  {
    programs: [JS.jest],
    language: "JavaScript",
    general: true,
    stays: WATCH_ALL,
  },
  {
    programs: [JS.playwright],
    language: "JavaScript",
    general: true,
    stays: ["--ui"],
  },
  { programs: [...JS.linters, JS.biome], language: "JavaScript", general: true },
  {
    programs: JS.runners,
    language: "JavaScript",
    general: true,
    shellLines: true,
    valued: JS.runnerValued,
    ownValued: JS.ownValued,
    grouping: ["run"],
    stays: [...WATCH_ALL, "watch"],
  },
  {
    programs: ["node"],
    language: "JavaScript",
    heavy: { tests: ["--test"] },
    valued: [
      ...["--test-name-pattern", "--test-skip-pattern", "-r", "--require", "--import"],
      ...["--loader", "--experimental-loader", "--env-file", "--conditions", "-C"],
      ...["--env-file-if-exists", "--test-reporter"],
      ...["--test-reporter-destination", "--test-concurrency", "--test-timeout"],
    ],
    questions: HELP,
    stays: ["--watch", "--watch-path", "--inspect-brk", "--inspect-wait"],
    named: JS.testFile,
  },
  {
    programs: ["webpack"],
    language: "JavaScript",
    bare: "build",
    // A name, an entry or a folder may be a word that stays, as `server`.
    valued: [
      ...["-c", "--config", "--config-name", "--name", "--mode", "--env", "--entry"],
      ...["-o", "--output-path"],
    ],
    questions: [...HELP, "-v", "help", "version", "info", "configtest"],
    stays: [...WATCH_SHORT, "--analyze", "serve", "server", "s", "watch", "w"],
  },
  {
    programs: ["vite"],
    language: "JavaScript",
    heavy: { build: ["build"] },
    valued: ["-c", "--config", "--mode", "-m", "--logLevel", "-l", "--base"],
    questions: HELP,
    stays: WATCH_SHORT,
  },
  {
    programs: ["next"],
    language: "JavaScript",
    heavy: { build: ["build"], lint: ["lint"] },
    questions: HELP,
  },
  {
    programs: ["turbo"],
    language: "JavaScript",
    heavy: { tests: ["test"], build: ["build"], "type-check": TYPE_CHECK_TASKS, lint: ["lint"] },
    valued: ["--filter", "-F"],
    questions: [...HELP, "--dry", "--dry-run", "--graph"],
    stays: ["--watch", "watch"],
    every: true,
    task: afterHash,
    variant: /^[:-]/,
  },
  {
    programs: ["pytest"],
    language: "Python",
    cost: 2,
    bare: "tests",
    valued: [
      ...["-k", "-m", "-o", "-p", "-c", "-n", "-W", "--deselect", "--ignore", "--ignore-glob"],
      ...["--rootdir", "--confcutdir", "--tb", "--maxfail", "--durations", "--junitxml", "--color"],
    ],
    questions: [
      ...[...HELP, "-V", "--co", "--collect-only", "--collectonly"],
      ...["--fixtures", "--funcargs", "--fixtures-per-test", "--markers", "--setup-plan"],
    ],
    stays: ["-f", "--looponfail", "--pdb", "--trace"],
    named: PYTHON_TEST_FILE,
  },
  {
    programs: ["unittest"],
    language: "Python",
    bare: "tests",
    valued: ["-k", "--durations"],
    questions: HELP,
    named: new RegExp(`${PYTHON_TEST_MODULE}|${PYTHON_TEST_FILE.source}`),
  },
  {
    programs: ["manage.py"],
    language: "Python",
    heavy: { tests: ["test"] },
    valued: ["--settings"],
    questions: HELP,
  },
  {
    programs: ["mypy"],
    language: "Python",
    cost: 2,
    bare: "type-check",
    questions: [...HELP, "-V"],
  },
  {
    programs: ["pyright"],
    language: "Python",
    bare: "type-check",
    questions: HELP,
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
    questions: [...HELP, "--list"],
  },
  {
    programs: ["go"],
    language: "Go",
    cost: 2.5,
    heavy: { tests: ["test"], build: ["build"], compile: ["vet", "install"] },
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
    valued: ["-pl", "--projects", "-P", "--activate-profiles"],
    questions: HELP,
    stays: ["run", "dev", "run-war", "run-exploded", "java", "start", "exec"],
    every: true,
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
    valued: [
      ...["-p", "--project-dir", "-x", "--exclude-task", "--task", "--configuration", "--group"],
    ],
    questions: [...HELP, "-?", "-m", "--dry-run", "buildEnvironment"],
    stays: [
      ...["-t", "--continuous", "--debug-jvm", "run", "bootRun", "bootTestRun", "quarkusDev"],
      ...["runServer", "jettyRun", "appRun"],
    ],
    every: true,
    variant: /^[A-Z]/,
  },
  {
    programs: ["dotnet"],
    language: ".NET",
    cost: 2,
    heavy: { tests: ["test"], build: ["build"], compile: ["publish", "pack"] },
    questions: [...HELP, "-?", "--info", "--list-tests"],
    slashOption: /^\/(?:[A-Za-z]+:|(?:m|nologo)$)/,
  },
  {
    programs: ["swift"],
    language: "Swift",
    cost: 2,
    heavy: { tests: ["test"], build: ["build"] },
    questions: [
      ...[...HELP, "-help", "--show-bin-path", "--show-codecov-path"],
      ...["--list-tests", "-l", "list"],
    ],
    grouping: ["test"],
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
    valued: ["-f", "--file", "--makefile", "--directory", "-I"],
    questions: [
      ...[...HELP, "-v", "-n", "--just-print", "--dry-run", "--recon"],
      ...["-q", "--question", "-p", "--print-data-base"],
    ],
    stays: ["run", "serve", "up", "dev", "start", "watch"],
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
    questions: [...HELP, "--list-presets"],
  },
  {
    programs: ["ctest"],
    language: "C, C++",
    bare: "tests",
    questions: [...HELP, "-N", "--show-only"],
  },
];
