import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ruleFor } from "../../src/domain/classify.ts";
import { NormalLine } from "../../src/domain/command-line.ts";
import { estimate, NO_PAST, type Past } from "../../src/domain/estimate.ts";
import { hears } from "../../src/domain/heard.ts";
import type { Rule, Where } from "../../src/domain/rule.ts";
import { kindDecides, plainOf, shapeOf } from "../../src/domain/task.ts";
import { readTool } from "../../src/domain/tool-reading.ts";
import { HEAVY_CLASSES, TOOLS } from "../../src/domain/tools.ts";

const TOP: Where = {
  repository: "/repository/.git",
  folder: "",
  place: { isFolder: (path) => ["tests", "."].includes(path), repositoryHas: () => false },
};
const lineOf = (line: string) => NormalLine.of(line.split(" "));
/** The class of a line, and whether the hook hears it. */
const read = (line: string): [string, boolean] => [
  ruleFor(lineOf(line), [], TOP).rule.class,
  hears(lineOf(line), []),
];

test.each([
  ["pytest", "tests"],
  ["python3.12 -m pytest", "tests"],
  ["python -X dev -m pytest", "tests"],
  [".venv/bin/python3 -u -m pytest -q", "tests"],
  ["python -m unittest", "tests"],
  ["python manage.py test", "tests"],
  ["./manage.py test", "tests"],
  ["uv run pytest", "tests"],
  ["uv run -m pytest", "tests"],
  ["uv run python -m pytest", "tests"],
  ["uv run --frozen --package web pytest", "tests"],
  ["uv tool run pytest", "tests"],
  ["uvx pytest", "tests"],
  ["poetry run pytest", "tests"],
  ["pdm run pytest", "tests"],
  ["hatch run pytest", "tests"],
  ["hatch test", "tests"],
  ["pipenv run pytest", "tests"],
  ["coverage run -m pytest", "tests"],
  ["python -m coverage run manage.py test", "tests"],
  ["mypy .", "type-check"],
  ["uv run pyright", "type-check"],
  ["npx pyright", "type-check"],
  ["cargo test", "tests"],
  ["cargo t name_b", "tests"],
  ["cargo +nightly nextest run", "tests"],
  ["cargo b --release", "build"],
  ["cargo check", "compile"],
  ["cargo clippy --all-targets", "compile"],
  ["go test ./...", "tests"],
  ["go build ./...", "build"],
  ["go vet ./...", "compile"],
  ["go install ./cmd/x", "compile"],
  ["mvn -B -q clean verify", "tests"],
  ["mvn -pl web test", "tests"],
  ["mvn -T 4 verify", "tests"],
  ["mvn -P ci package", "compile"],
  ["./mvnw clean package", "compile"],
  ["gradle -p sub test", "tests"],
  ["./gradlew :app:test", "tests"],
  ["gradle testDebugUnitTest", "tests"],
  ["gradle assembleDebug", "compile"],
  ["gradle bootJar", "compile"],
  ["gradle build", "build"],
  ["dotnet test", "tests"],
  ["dotnet publish -c Release", "compile"],
  ["swift build", "build"],
  ["bundle exec rspec", "tests"],
  ["rake test", "tests"],
  ["bin/rails test", "tests"],
  ["rails test:system", "tests"],
  ["make -j 8 test", "tests"],
  ["make", "compile"],
  ["make -j 8 all", "compile"],
  ["cmake --build build", "compile"],
  ["ctest", "tests"],
  ["vendor/bin/phpunit", "tests"],
  ["node --test", "tests"],
  ["webpack --mode production", "build"],
  ["npx webpack", "build"],
  ["pnpm exec nx run app:test", "tests"],
  ["nx run-many -t test", "tests"],
  ["nx run-many --targets=lint,build", "build"],
  ["turbo run build test", "tests"],
  ["ng test --watch=false", "tests"],
  ["ng test --no-watch", "tests"],
  ["ng test --watch false", "tests"],
  ["pnpm exec vite build", "build"],
])("`%s` is of the class %s, and heard", (line, name) => {
  expect(read(line)).toEqual([name, true]);
});

test.each([
  ["pytest tests/test_a.py", "tests of named files"],
  ["pytest a_test.py::test_x", "tests of named files"],
  ["rspec spec/a_spec.rb:12", "tests of named files"],
  ["bin/rails test test/models/a_test.rb", "tests of named files"],
  ["node --test a.test.js", "tests of named files"],
  ["phpunit tests/ATest.php", "tests of named files"],
])("`%s` is a run on named files: light", (line, name) => {
  expect(ruleFor(lineOf(line), [], TOP).rule).toMatchObject({ class: name, cost: 0.5 });
});

test.each([
  ...["make -n", "make -v", "make -h", "make -p", "make -q", "make -kn test"],
  ...["pytest --co", "pytest --fixtures", "pytest --markers", "pytest -h", "pytest -V"],
  ...["pytest --version", "go test -h", "go test -list .", "cargo test -- --list"],
  ...["gradle test --dry-run", "gradle help --task build", "dotnet test --list-tests"],
  ...["swift build --show-bin-path", "rspec --dry-run", "turbo run build --dry"],
])("`%s` asks a question: not heard", (line) => {
  const [name, heard] = read(line);
  expect(["question", "other"]).toContain(name);
  expect(heard).toBe(false);
});

/** Light everyday lines: a refusal would cost the agent a call for nothing. */
test.each([
  ...["go help build", "go doc build", "cargo help build", "nx show project build"],
  ...["ng generate component build", "cargo fmt", "cargo run", "cargo add serde", "go mod tidy"],
  ...["make clean", "make help", "make check-format", "mvn dependency:tree", "gradle tasks"],
  ...["gradle -x test tasks", "dotnet run", "dotnet build-server shutdown", "vite", "next dev"],
  ...["node server.js", "node server.js --test", "cmake -B build"],
  ...["manage.py runserver", "rails server"],
])("`%s` is no heavy command", (line) => {
  expect(read(line)).toEqual(["other", false]);
});

test.each([
  "node --test --watch",
  "webpack serve",
  "ng test",
  "ng build --watch",
  "vite build --watch",
  "vite build -w",
  "turbo watch build",
  "gradle test --continuous",
  "gradle build -t",
  "pyright --watch",
  "npm run check -- --watch",
  "pnpm build --watch",
  "npx tsc --noEmit --watch",
  "npx vitest watch",
  "cargo watch -x test",
  "dotnet watch test",
])("`%s` would not end: not heard", (line) => {
  expect(read(line)[1]).toBe(false);
});

test.each([
  "docker build .",
  "pip install x",
  "uv sync",
  "tox",
  "deno test",
  "uv run --directory x pytest",
  "uv run deploy",
  "python scripts/build.py",
  "python -c print",
  "sh -c pytest",
  "go -C sub test",
  "menisk run -- pytest",
])("the hook does not hear `%s`", (line) => {
  expect(hears(lineOf(line), [])).toBe(false);
});

describe("a rule of the person covers any other tool", () => {
  const own: Rule[] = [
    { class: "tox", why: "w", match: /^tox\b/, cost: 4, timeout: 30, cached: false },
  ];
  test("it is heard, and only with the rule", () => {
    expect([hears(lineOf("tox -e py"), own), hears(lineOf("tox -e py"), [])]).toEqual([
      true,
      false,
    ]);
  });
  test("never what is queued already, whatever the rule matches", () => {
    const all = own.map((rule) => ({ ...rule, match: /tox/ }));
    expect(hears(lineOf("menisk run -- tox"), all)).toBe(false);
    expect(hears(lineOf("mq run -- tox"), all, "mq run --")).toBe(false);
    expect(hears(lineOf("sudo tox"), all, "mq run --")).toBe(true);
  });
});

/** The cases that the table itself gives: every word of every tool is read as what the table says of it. */
describe("the table", () => {
  const tools = TOOLS.filter(({ general }) => !general);
  const words = tools.flatMap((tool) =>
    tool.programs.flatMap((program) =>
      HEAVY_CLASSES.flatMap((name) =>
        (tool.heavy?.[name] ?? []).map((word) => [program, word, name] as const),
      ),
    ),
  );
  test.each(words)("`%s %s` is of the class %s", (program, word, name) => {
    // `ng test` stays unless it is told to run once.
    const once = TOOLS.some(
      (tool) => tool.watches?.includes(word) && tool.programs.includes(program),
    );
    const line = [program, word, ...(once ? ["--no-watch"] : [])].join(" ");
    expect(read(line)).toEqual([name, true]);
  });

  test.each(tools.flatMap(({ programs, bare }) => (bare ? [[programs[0], bare] as const] : [])))(
    "`%s` alone is of the class %s",
    (program, name) => {
      expect(read(String(program))).toEqual([name, true]);
    },
  );

  test.each(
    TOOLS.flatMap(({ programs, questions = [] }) =>
      questions.map((word) => `${programs[0]} ${word}`),
    ),
  )("`%s` is not heard", (line) => {
    expect(hears(lineOf(line), [])).toBe(false);
  });

  test.each(
    TOOLS.flatMap(({ programs, stays = [] }) => stays.map((word) => `${programs[0]} ${word}`)),
  )("`%s` is not heard", (line) => {
    expect(hears(lineOf(line), [])).toBe(false);
  });

  test("a program is of one tool", () => {
    const programs = TOOLS.flatMap((tool) => tool.programs);
    expect(programs.filter((one, at) => programs.indexOf(one) !== at)).toEqual([]);
  });

  test("the reader names no tool: what differs between two of them is data", () => {
    const reader = readFileSync(join(import.meta.dir, "../../src/domain/tool-reading.ts"), "utf8");
    const runners = TOOLS.find((tool) => tool.programs.includes("npm"))?.programs ?? [];
    const named = TOOLS.flatMap((tool) => tool.programs)
      .filter((program) => !runners.includes(program))
      .filter((program) => new RegExp(`"${program}"`).test(reader));
    expect(named).toEqual([]);
  });
});

/** Every option a launcher reads is passed over to the command behind: one dropped from its list loses the command. */
test.each([
  ["uv run", "-p --python --package --env-file --with --with-editable --with-requirements", 1],
  ["uv run", "--extra --group --only-group --no-group --index-url", 1],
  ["uv run", "-q -v --frozen --locked --offline --isolated --exact --no-sync --no-project", 0],
  ["uv run", "--no-dev --dev --all-extras --all-packages --all-groups --no-cache", 0],
  ["uvx", "-p --python --from --with", 1],
  ["uvx", "-q -v --isolated --offline", 0],
  ["python", "-W -X", 1],
  ["python", "-B -E -I -O -P -b -q -s -u -v", 0],
  ["coverage run", "--source --omit --include --data-file --rcfile", 1],
  ["coverage run", "-a --append --branch --parallel-mode -p", 0],
  ["poetry run", "-q -v -vv --no-ansi", 0],
  ["pdm run", "--venv", 1],
  ["pdm run", "-v", 0],
  ["bundle exec", "--keep-file-descriptors", 0],
] as const)("`%s` passes over %s", (launcher, options, values) => {
  for (const option of options.split(" ")) {
    const value = values ? " x" : "";
    const module = launcher === "python" ? " -m" : "";
    const line = lineOf(`${launcher} ${option}${value}${module} pytest`);
    expect([option, line.words, line.otherCommand]).toEqual([option, ["pytest"], true]);
  }
});

const task = (line: string) => JSON.stringify(["/r/.git", "", ...line.split(" ")]);
const passes = (peak: number) => Array.from({ length: 3 }, () => ({ peak, showsNeed: true }));

describe("the price of a kind", () => {
  test.each([
    ["go test ./pkg/a", "go test ./pkg/b"],
    ["cargo test name_a", "cargo test name_b"],
    ["pytest -k a", "pytest -k b"],
    ["go test -run=TestA ./a", "go test -run=TestB ./b"],
    ["mvn -Dtest=A test", "mvn -Dtest=B test"],
    ["gradle test --tests A", "gradle test --tests B"],
  ])("`%s` teaches `%s`", (before, after) => {
    expect(shapeOf(task(after))).toBe(shapeOf(task(before)));
    expect(kindDecides(task(after))).toBe(true);
  });

  test.each([
    ["pytest -k a", "pytest"],
    ["cargo test name_a", "cargo test"],
    ["go test ./pkg/a", "go test ./..."],
    ["cargo build", "cargo test"],
    ["cargo build", "cargo build --release"],
    ["uv run --package web pytest -k a", "pytest -k a"],
    ["uv run --package web pytest -k a", "uv run --package api pytest -k a"],
  ])("`%s` says nothing of `%s`", (before, after) => {
    expect(shapeOf(task(after))).not.toBe(shapeOf(task(before)));
  });

  test("a trusted kind lowers the figure of a tool, and of no expression of JavaScript", () => {
    const basis = { fallback: 4, given: null, unknown: false, ofWrapper: false };
    const past: Past = { ...NO_PAST, alike: passes(0.2), kindDecides: true };
    expect(estimate(past, basis)).toEqual({ cost: 0.2, from: "alike" });
    expect(estimate({ ...past, kindDecides: false }, basis).cost).toBe(4);
    expect(kindDecides(task("npx vitest run -t a"))).toBe(false);
  });

  test("a launcher makes another command, which borrows nothing of the plain one", () => {
    expect(plainOf(task("uv run --package web pytest"))).toBeUndefined();
    expect(plainOf(task("timeout 60 pytest"))).toBe(task("pytest"));
  });
});

test("a command is read once by the reader, past any number of runners", () => {
  expect(readTool(`${"npx ".repeat(100_000)}webpack`.split(" "))?.what).toBe("build");
});
