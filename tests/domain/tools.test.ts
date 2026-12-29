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
import { TOOLS } from "../../src/domain/tools.ts";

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
  ["make -j 8 test", "tests"],
  ["make", "compile"],
  ["make -j 8 all", "compile"],
  ["cmake --build build", "compile"],
  ["ctest", "tests"],
  ["node --test", "tests"],
  ["webpack --mode production", "build"],
  ["npx webpack", "build"],
  ["turbo run build test", "tests"],
  ["pnpm exec vite build", "build"],
  ["pnpm exec turbo run lint", "lint"],
  ["turbo run test --filter=web", "tests"],
  ["next build", "build"],
  ["pytest -x -q --tb=short tests", "tests"],
  ["pytest --cov=app tests/unit", "tests"],
  ["pytest --deselect tests/test_a.py::test_x", "tests"],
  ["pytest --ignore tests/test_slow.py", "tests"],
  ["pytest --ignore=tests/test_slow.py", "tests"],
  ["pytest --unknown-option tests/test_a.py", "tests"],
  ["pytest -c tests/pytest.ini", "tests"],
  ["node --test --import ./setup.test.js", "tests"],
  ["node --test --experimental-strip-types", "tests"],
  ["cmake --build build --target all", "compile"],
  ["cmake --build build -j 8", "compile"],
  ["ctest -R unit --output-on-failure", "tests"],
  ["uv run --quiet -n -w pytest-cov pytest", "tests"],
  ["dotnet test /p:CollectCoverage=true", "tests"],
  ["dotnet build -p:Configuration=Release", "build"],
  ["gradle test --tests FooTest", "tests"],
  ["mvn -Dtest=FooTest test", "tests"],
  ["swift test --filter FooTests", "tests"],
  ["go test -run TestA ./...", "tests"],
  ["vitest --project dev", "tests"],
  ["webpack --env v", "build"],
  ["turbo run web#build", "build"],
  ["turbo run test:unit", "tests"],
  ["mvn -P dev package", "compile"],
  ["swift build --product test", "build"],
  ["make clean test", "tests"],
  ["cargo --color never test", "tests"],
])("`%s` is of the class %s, and heard", (line, name) => {
  expect(read(line)).toEqual([name, true]);
});

test.each([
  ["pytest tests/test_a.py", "tests of named files"],
  ["pytest a_test.py::test_x", "tests of named files"],
  ["node --test a.test.js", "tests of named files"],
  ["pytest -x -v tests/test_a.py", "tests of named files"],
  ["pytest -k slow tests/test_a.py", "tests of named files"],
  ["node --test --import ./setup.js a.test.js", "tests of named files"],
  ["pytest -p no:cacheprovider tests/test_a.py", "tests of named files"],
  ["python -m unittest -v test_a.py", "tests of named files"],
  ["python -m unittest --durations 5 test_a.py", "tests of named files"],
  ["python -m unittest -k a test_a.py", "tests of named files"],
])("`%s` is a run on named files: light", (line, name) => {
  expect(ruleFor(lineOf(line), [], TOP).rule).toMatchObject({ class: name, cost: 0.5 });
});

test.each([
  ...["make -n", "make -v", "make -h", "make -p", "make -q", "make -kn test"],
  ...["pytest --co", "pytest --fixtures", "pytest --markers", "pytest -h", "pytest -V"],
  ...["pytest --version", "go test -h", "go test -list .", "cargo test -- --list"],
  ...["gradle test --dry-run", "gradle help --task build", "dotnet test --list-tests"],
  ...["swift build --show-bin-path", "swift test list", "turbo run build --dry"],
  ...["turbo run build --graph", "mypy -V", "mypy --version", "pyright --help"],
  ...["webpack v", "webpack h", "webpack i", "webpack help", "webpack configtest"],
  ...["gradle :app:buildEnvironment", "gradlew -q build -m", "cargo test -V", "cargo test --list"],
  ...["mvn -v", "ctest -N", "ctest --show-only", "cmake --build build --help"],
  ...["next build --help", "vite build -h", "node --test --help", "manage.py test --help"],
  ...["python -m unittest -h", "dotnet test -t", "go build -n ./...", "mvn verify -h"],
])("`%s` asks a question: not heard", (line) => {
  const [name, heard] = read(line);
  expect(["question", "other"]).toContain(name);
  expect(heard).toBe(false);
});

/** A value is no watcher and no question, and a text with spaces is no line for a shell. */
test.each([
  ["vitest run --project dev", "tests"],
  ["vitest run -t watch", "tests"],
  ["vitest run --watch=false", "tests"],
  ["cargo test watch", "tests"],
])("`%s` ends: it is of the class %s, and heard", (line, name) => {
  expect(read(line)).toEqual([name, true]);
});

test.each([
  [["pytest", "-m", "not slow"], "tests"],
  [["pytest", "-k", "a or b"], "tests"],
  [["pytest", "-mnot slow"], "tests"],
  [["pytest", "-k", "sh"], "tests"],
  [["go", "build", "-ldflags", "-s -w"], "build"],
  [["go", "test", "-run", "TestA|TestB with space"], "tests"],
  [["gradle", "test", "--tests", "a b"], "tests"],
  [["cargo", "build", "--features", "a b"], "build"],
  [["npx", "vitest", "run", "-t", "renders the page"], "tests"],
  [["jest", "-t", "renders the page"], "tests"],
  [["npx", "playwright", "test", "-g", "renders the page"], "tests"],
  [["dotnet", "test", "--filter", "Name~a | Name~b"], "tests"],
  [["swift", "test", "--filter", "a b"], "tests"],
])("%j holds a text with a space: it is of the class %s, and heard", (words, name) => {
  const line = NormalLine.of(words);
  expect([ruleFor(line, [], TOP).rule.class, hears(line, [])]).toEqual([name, true]);
});

test.each([
  [["pytest", "--rootdir", "../other"]],
  [["pytest", "-k", "a", "/elsewhere"]],
  [["cargo", "test", "a b"]],
  [["node", "-e", "require('x')  "]],
  [["npx", "-c", "cd app && tsc"]],
])("%j may leave the folder or hold a line for a shell: not heard", (words) => {
  expect(hears(NormalLine.of(words), [])).toBe(false);
});

/** Light everyday lines: a refusal would cost the agent a call for nothing. */
test.each([
  ...["go help build", "go doc build", "cargo fmt", "cargo run", "cargo add serde", "go mod tidy"],
  ...["make clean", "make help", "make check-format", "mvn dependency:tree", "gradle tasks"],
  ...["gradle -x test tasks", "dotnet run", "dotnet build-server shutdown", "vite", "next dev"],
  ...["node server.js", "node server.js --test", "cmake -B build"],
  ...["manage.py runserver", "cmake --build build --target clean", "cmake --build build -t help"],
  ...["cmake --build build --target=clean", "vite --mode build", "turbo run dev --filter lint"],
  ...["python manage.py --settings test runserver", "mvn -pl test dependency:tree"],
  ...["make -C test clean"],
  ...["gradle -q dependencies --configuration testRuntimeClasspath"],
  ...["gradle dependencyInsight --dependency test", "turbo run dev", "next start"],
])("`%s` is no heavy command", (line) => {
  expect(read(line)).toEqual(["other", false]);
});

test.each([
  "node --test --watch",
  "webpack serve",
  "webpack s",
  "webpack watch",
  "webpack w",
  "webpack --mode production -w",
  "vite build --watch",
  "vite build -w",
  "turbo watch build",
  "gradle test --continuous",
  "gradle build -t",
  "gradle build bootRun",
  "gradlew :app:run",
  "mvn compile quarkus:dev",
  "mvn package cargo:run",
  "mvn package spring-boot:run",
  "pytest -f",
  "pyright --watch",
  "pyright -w",
  "npm run check -- --watch",
  "pnpm build --watch",
  "npx tsc --noEmit --watch",
  "npx vitest watch",
  "vitest dev",
  "vitest --ui",
  "npx playwright test --ui",
  "jest --watchAll",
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
  });
  test("a program outside the table is spoken of from its first word only", () => {
    const speaking = (match: RegExp) => own.map((rule) => ({ ...rule, match }));
    const e2e = speaking(/\be2e\b/);
    for (const line of ["cat e2e.log", "ls e2e", "grep -r e2e src", "git checkout e2e"])
      expect([line, hears(lineOf(line), e2e)]).toEqual([line, false]);
    expect(hears(lineOf("e2e --all"), e2e)).toBe(true);
    expect(hears(lineOf("cargo run e2e"), e2e)).toBe(true);
    expect(hears(lineOf("timeout 60 tox"), speaking(/^timeout 60 tox/))).toBe(true);
  });
});

describe("the table", () => {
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
  ["uv run", "--no-dev --all-extras --all-packages --all-groups --no-cache", 0],
  ["uv run", "--quiet --verbose -n", 0],
  ["uv run", "-w", 1],
  ["uvx", "-p --python --from --with", 1],
  ["uvx", "-q -v --isolated --offline", 0],
  ["python", "-W -X", 1],
  ["python", "-B -E -I -O -P -b -q -s -u -v", 0],
  ["coverage run", "--source --omit --include --data-file --rcfile", 1],
  ["coverage run", "-a --append --branch --parallel-mode -p", 0],
  ["poetry run", "-q -v -vv --no-ansi", 0],
  ["pdm run", "--venv", 1],
  ["pdm run", "-v", 0],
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
    ["cargo test name_a", "cargo test name_b"],
    ["cargo test -- --nocapture name_a", "cargo test -- --nocapture name_b"],
    ["pytest -k a", "pytest -k b"],
    ["pytest -ka", "pytest -kb"],
    ["go test -run=TestA ./a", "go test -run=TestB ./a"],
    ["mvn -Dtest=A test", "mvn -Dtest=B test"],
    ["gradle test --tests A", "gradle test --tests B"],
    ["ctest -R a", "ctest -R b"],
    ["node --test --test-name-pattern a", "node --test --test-name-pattern b"],
    ["cargo test -- --skip a", "cargo test -- --skip b"],
    ["python -m unittest -k a", "python -m unittest -k b"],
    ["python manage.py test --tag slow", "python manage.py test --tag fast"],
    ["dotnet test --filter A", "dotnet test --filter B"],
    ["swift test --filter A", "swift test --filter B"],
  ])("`%s` teaches `%s`", (before, after) => {
    expect(shapeOf(task(after))).toBe(shapeOf(task(before)));
    expect(kindDecides(task(after))).toBe(true);
  });

  test.each([
    ["pytest tests/unit/test_a.py", "pytest tests"],
    ["pytest -k a", "pytest"],
    ["mypy a.py", "mypy ."],
    ["pyright a.py", "pyright"],
    ["dotnet test A.csproj", "dotnet test All.sln"],
    ["cargo build -p tiny", "cargo build -p huge"],
    ["cargo test --test small", "cargo test --test all"],
    ["turbo run build --filter=a", "turbo run build --filter=*"],
    ["cmake --build b --target tiny", "cmake --build b --target all"],
    ["go test ./pkg/a", "go test ./pkg/b"],
    ["go test ./pkg/a", "go test ./..."],
    ["cargo test name_a", "cargo test"],
    ["cargo test --unknown value", "cargo test --unknown other"],
    ["cargo nextest run a", "cargo nextest list a"],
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
