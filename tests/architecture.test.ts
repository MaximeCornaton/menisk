import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { DAY } from "../src/domain/day.ts";
import { readSourceTree } from "./source-tree.ts";

const SRC = join(import.meta.dir, "..", "src");
const TESTS = import.meta.dir;
const { files, sourceOf, derive } = readSourceTree(SRC, "src", (name) => name.endsWith(".ts"));

/** One import, export-from or dynamic import of a file, as the one reader of specifiers tells it. */
interface Import {
  /** The specifier as written. */
  specifier: string;
  /** For a relative specifier, the file of `src` it names (`domain/exits.ts`); otherwise undefined. */
  path: string | undefined;
  /** What stands between `import` or `export` and `from`: `{ a, b }`, `type { a }`, `* as x`; undefined with no clause. */
  clause: string | undefined;
  /** `export` for a re-export. */
  keyword: "import" | "export";
  form: "static" | "bare" | "dynamic";
}

// Every spelling of a specifier is read here and nowhere else: static, re-export, bare and dynamic forms, both quote
// styles. The spelling of its ending (`.ts`) is closed by Biome's `useImportExtensions`, and tsc refuses a file that
// does not exist, so a specifier read here always names the file it resolves to. The comments are removed first, so a
// comment that holds the words neither counts nor hides an import; the static and bare forms start a line (Biome writes
// them at column 0), and a dynamic import is read wherever it is.
const IMPORT_FORMS = [
  { form: "static", pattern: /^(import|export)\b([^"';()]*?)\bfrom\s*(["'])([^"']+)\3/gm },
  { form: "bare", pattern: /^(import)()\s*(["'])([^"']+)\3/gm },
  { form: "dynamic", pattern: /\b(import)()\s*\(\s*(["'])([^"']+)\3/g },
] as const;

/** A string literal (double, single or backtick, with its escapes), or else a comment: the first thing met decides. */
const STRING_OR_COMMENT =
  /("(?:[^"\\\n]|\\[\s\S])*"|'(?:[^'\\\n]|\\[\s\S])*'|`(?:[^`\\]|\\[\s\S])*`)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g;

/**
 * A source without its comments: a commented-out import, an honest case, neither counts nor hides one. A string is
 * kept whole, so `"dir/*"` and `"https://x"` open no comment. Forms it still does not read, as honest limits: a regex
 * literal that holds `/*`, a quote or `//`, and a backtick inside the `${}` of a template.
 */
const withoutComments = (source: string) =>
  source.replace(STRING_OR_COMMENT, (_, text: string | undefined) => text ?? "");

/** Every import of a source in every form, `name` being its file of `src`. Pure: the one reader of specifiers. */
function importsIn(name: string, source: string): Import[] {
  const code = withoutComments(source);
  return IMPORT_FORMS.flatMap(({ form, pattern }) =>
    [...code.matchAll(pattern)].map(
      ([, keyword, clause = "", , specifier = ""]): Import => ({
        specifier,
        path: specifier.startsWith(".")
          ? posix.normalize(posix.join(posix.dirname(name), specifier))
          : undefined,
        clause: form === "static" ? clause.trim() : undefined,
        keyword: keyword === "export" ? "export" : "import",
        form,
      }),
    ),
  );
}

/** Every import of a file of `src`, read once when the file loads. */
const importsOf = derive(({ name, source }) => importsIn(name, source));

/** Whether a file of `src` loads a module, in any form of import. */
const loads = (name: string, module: string) =>
  importsOf(name).some(({ specifier }) => specifier === module);

const { files: testFiles } = readSourceTree(TESTS, "tests", (name) => name.endsWith(".ts"));

/** Every file a file imports, however deep: by static and dynamic imports alike, or by those `follows` takes. */
function reached(start: string, follows: (taken: Import) => boolean = () => true): Set<string> {
  const seen = new Set<string>();
  const todo = [start];
  for (let name = todo.pop(); name !== undefined; name = todo.pop()) {
    if (seen.has(name)) continue;
    seen.add(name);
    for (const taken of importsOf(name))
      if (taken.path !== undefined && follows(taken)) todo.push(taken.path);
  }
  return seen;
}

/** The names of the files whose code, comments left out, holds what `pattern` says. */
const holding = (pattern: RegExp) =>
  files
    .filter(({ source }) => pattern.test(withoutComments(source)))
    .map(({ name }) => name)
    .sort();

/** Every way to ask which system or processor this is. */
const READS_PLATFORM = new RegExp(
  [
    String.raw`\bprocess\s*\.\s*(?:platform|arch)\b`,
    String.raw`\bprocess\s*\[\s*["'\x60](?:platform|arch)["'\x60]\s*\]`,
    String.raw`\{[^}]*\b(?:platform|arch)\b[^}]*\}\s*=\s*process\b`,
    String.raw`\bos\.(?:platform|type|release|arch)\(`,
    String.raw`\b(?:platform|arch)\(\)`,
    String.raw`import\s*\{[^}]*\b(?:platform|type|release|arch)\b[^}]*\}\s*from\s*["']node:os["']`,
  ].join("|"),
);

/** What each layer may import, besides itself. The domain holds the rules and touches nothing. */
const ALLOWED: Record<string, { layers: string[]; runtime: boolean }> = {
  domain: { layers: [], runtime: false },
  adapters: { layers: ["domain"], runtime: true },
  app: { layers: ["domain", "adapters"], runtime: false },
  cli: { layers: ["domain", "adapters", "app"], runtime: true },
};

describe("the reader of imports", () => {
  const specifiersOf = (source: string) =>
    importsIn("cli/fixture.ts", source).map(({ specifier }) => specifier);

  test("a commented-out import, by line or by block, does not count", () => {
    expect(specifiersOf('// import "./a.ts";\nimport "./b.ts";')).toEqual(["./b.ts"]);
    expect(specifiersOf('/*\nimport "./a.ts";\n*/\nimport "./b.ts";')).toEqual(["./b.ts"]);
  });

  test("a line comment hides the import it holds and no more", () => {
    expect(specifiersOf('// await import("./a.ts");\nimport "./b.ts";')).toEqual(["./b.ts"]);
  });

  test("an import after a block comment counts", () => {
    expect(specifiersOf('/* a note */\nimport { a } from "./a.ts";')).toEqual(["./a.ts"]);
  });

  test("a block comment hides no import that follows it", () => {
    const hidden = '/*\nimport type\n*/\nimport { P } from "../domain/exits.ts";';
    expect(importsIn("cli/fixture.ts", hidden).map(({ clause }) => clause)).toEqual(["{ P }"]);
  });

  test("a string holding the start of a comment opens none", () => {
    expect(specifiersOf('const a = "dir/*";\nimport "./a.ts";\nconst b = "*/";')).toEqual([
      "./a.ts",
    ]);
    expect(specifiersOf('const url = "https://x.test"; await import("./a.ts");')).toEqual([
      "./a.ts",
    ]);
    expect(specifiersOf("const a = `dir/*`; await import('./a.ts'); // import './b.ts'")).toEqual([
      "./a.ts",
    ]);
  });

  test("an escaped quote does not end a string", () => {
    expect(specifiersOf('const a = "say \\" // not a comment"; await import("./a.ts");')).toEqual([
      "./a.ts",
    ]);
  });

  test("a backslash before a newline stays inside its string, whatever the quote", () => {
    for (const quote of ['"', "'", "`"])
      expect(
        specifiersOf(`const a = ${quote}one \\\n// two${quote}; await import("./a.ts");`),
      ).toEqual(["./a.ts"]);
  });

  test("a relative specifier names its file of src, and a name that is not one is refused", () => {
    expect(importsIn("cli/fixture.ts", 'import "../domain/exits.ts";')[0]?.path).toBe(
      "domain/exits.ts",
    );
    expect(() => importsOf("cli/nothing.ts")).toThrow("is not a file of src");
  });
});

describe("architecture", () => {
  test.each(files)("$name imports only the layers below it", ({ name }) => {
    const layer = name.split("/")[0] ?? "";
    const allowed = ALLOWED[layer];
    if (!allowed) throw new Error(`${layer} is not a layer`);
    for (const { specifier, path } of importsOf(name)) {
      if (specifier.endsWith("/package.json")) {
        // The version has one home, read by the one file that tells it.
        expect(name).toBe("cli/version.ts");
      } else if (path !== undefined) {
        expect([layer, ...allowed.layers]).toContain(path.split("/")[0] ?? "");
      } else {
        expect({ target: specifier, allowed: allowed.runtime }).toEqual({
          target: specifier,
          allowed: true,
        });
      }
    }
  });

  // An agent is a file of adapters/agents/: nothing else names one, so a new agent edits nothing else.
  // The files of tokens and transcripts say Claude because they read the files Claude Code writes.
  const READS_CLAUDE_FILES = new Set([
    "adapters/claude-transcripts.ts",
    "adapters/usage-store.ts",
    "app/index-transcripts.ts",
    "app/token-report.ts",
    "cli/tokens.ts",
    "domain/prices.ts",
  ]);
  test.each(files)("$name names no coding agent", ({ name, source }) => {
    if (name.startsWith("adapters/agents/")) return;
    const words = READS_CLAUDE_FILES.has(name)
      ? /codex|cursor|gemini|copilot/i
      : /claude|codex|cursor|gemini|copilot/i;
    expect(source.match(words)?.[0]).toBeUndefined();
  });

  // Bun.spawnSync loses the output of a command now and then, and blocks the process it runs in.
  test.each(files)("$name starts no process synchronously", ({ source }) => {
    expect(source).not.toMatch(/(spawn|exec|execFile)Sync/);
  });

  // Three places choose the system: the rest asks `system`, reads the awake clock through `clock` or takes the
  // terminal through `terminalModes`, and cannot tell macOS from Linux. The awake clock has a chooser of its own, since
  // `system` is loaded by the code that waits on it, and so have the modes of the terminal, which only a screen needs.
  const CHOOSERS = ["adapters/system.ts", "adapters/awake.ts", "adapters/terminal-modes.ts"];
  test.each(files)("$name reaches into a system only through adapters/system.ts", ({ name }) => {
    const own = name.match(/^adapters\/(macos|linux|windows)\//)?.[1];
    const allowed = CHOOSERS.includes(name) ? ["macos", "linux", "windows"] : own ? [own] : [];
    const reached = importsOf(name).map(
      ({ path }) => path?.match(/^adapters\/(macos|linux|windows)\//)?.[1],
    );
    expect(reached.filter((system) => system !== undefined && !allowed.includes(system))).toEqual(
      [],
    );
  });

  // One place reads which system this is, so the choosers cannot disagree; the tests read it in one place too
  // (tests/platform.ts).
  test.each(files)(
    "$name reads process.platform only in adapters/platform.ts",
    ({ name, source }) => {
      if (name === "adapters/platform.ts") return;
      expect(source.match(READS_PLATFORM)?.[0]).toBeUndefined();
    },
  );

  // The factory is the choice: `systemName` is read by the choosers only (and defined in platform.ts), so no
  // other place picks an adapter by system, whether by import, by table or by a branch on the name.
  test.each(files)(
    "$name does not choose an adapter by system, only the choosers do",
    ({ name, source }) => {
      if (name === "adapters/platform.ts" || CHOOSERS.includes(name)) return;
      expect(source.match(/\bsystemName\b|\bLOADERS\b/)?.[0]).toBeUndefined();
    },
  );

  test.each(testFiles)(
    "tests/$name reads process.platform only in tests/platform.ts",
    ({ name, source }) => {
      if (name === "platform.ts" || name === "architecture.test.ts") return;
      expect(source.match(READS_PLATFORM)?.[0]).toBeUndefined();
    },
  );

  // The ways to read the system, so that none is a way round: each is a line of a fixture.
  test.each([
    "process.platform",
    "process.arch",
    'process["platform"]',
    "const { platform } = process;",
    "const { arch: cpu } = process;",
    'import { platform } from "node:os";',
    'import { type, release } from "node:os";',
    "os.platform()",
    "os.type()",
    "os.release()",
    "os.arch()",
    "platform()",
  ])("the guard on the system sees %s", (line) => {
    expect(line.match(READS_PLATFORM)?.[0]).toBeDefined();
  });

  test.each([
    "const platformName = systemName;",
    'import { tmpdir } from "node:os";',
    "const types = os.cpus();",
  ])("the guard on the system leaves %s alone", (line) => {
    expect(line.match(READS_PLATFORM)).toBeNull();
  });

  // One way to read time. A duration is told by the awake clock, an instant by the calendar, and both come from one
  // reading of `clock`: no file reads either on its own, so no limit, wait or history can count a sleep by a slip.
  // The one calendar read that is no instant of a job is the stamp of a backup file name.
  const READS_TIME =
    /\bDate\.now\(|\bnew Date\(|\bperformance\.now\(|\bhrtime\b|\bBun\.nanoseconds\b|\bprocess\.uptime\b|\bAbortSignal\.timeout\b/;
  test.each(files)("$name reads time only through adapters/clock.ts", ({ name, source }) => {
    if (name === "adapters/clock.ts" || name === "adapters/hook-file.ts") return;
    expect(source.match(READS_TIME)?.[0]).toBeUndefined();
  });

  // Every file that waits on a timer, with why and how: the one list that the two tests below read. A timer is armed
  // on the awake clock by `within`, or it is raw, and then it is one of these: a pause between two looks at a deadline
  // that `clock` tells, or the period of a sampling or of a screen. A file that is not `raw` may only call `within`.
  // None of them ends anything by itself.
  const WAITS: Record<string, { why: string; raw: boolean }> = {
    "adapters/agents/claude.ts": { why: "the limit of one question to `ps`", raw: false },
    "adapters/posix/start.ts": { why: "the wait for the guard to say it is ready", raw: false },
    "adapters/release.ts": { why: "the limit of one request for a release", raw: false },
    "adapters/stop.ts": { why: "the ladder", raw: true },
    "adapters/within.ts": { why: "the timer `within` is made of", raw: true },
    "app/supervise.ts": { why: "the time limit and the last wait of a job", raw: true },
    "app/wait-for-turn.ts": { why: "the poll of a waiting job", raw: false },
    "app/while-busy.ts": {
      why: "the pause between the tries of a yielding act, which waits for the queue",
      raw: true,
    },
    "cli/terminal/loop.ts": {
      why: "the pace of the live screen: when it reads again, no process is stopped",
      raw: true,
    },
    "cli/terminal/writer.ts": {
      why: "the bound of one write to a terminal that may have stopped taking output",
      raw: false,
    },
  };
  // `busy_timeout` of SQLite is the one wait that is not ours: its own retries, summed, whatever the clock. It is
  // set by the connection, from the wait of the attempt of an act.
  const RAW_TIMER = /\b(?:Bun\.sleep|setTimeout|setInterval)\(/;
  // Both ways: a raw timer outside the list fails, and so does an entry that says raw where no raw timer is left.
  test("a timer is raw in exactly the files of the list of waits that say so", () => {
    expect(
      files
        .filter(({ source }) => RAW_TIMER.test(source))
        .map(({ name }) => name)
        .sort(),
    ).toEqual(
      Object.entries(WAITS)
        .filter(([, wait]) => wait.raw)
        .map(([name]) => name)
        .sort(),
    );
    expect(
      files.filter(({ source }) => source.includes("busy_timeout")).map(({ name }) => name),
    ).toEqual(["adapters/open-database.ts"]);
    // The door says the pragma, on the word of the connection alone.
    expect(
      files
        .filter(({ source }) => /\bwaitUpTo\(/.test(source))
        .map(({ name }) => name)
        .sort(),
    ).toEqual(["adapters/connections.ts", "adapters/open-database.ts"]);
  });

  // A hook loads the clock for the limits it shares and never reads it: the read of the awake clock is made by the
  // first `now`, and the C library of Linux is bound by it too.
  test("loading the clock reads nothing and opens no library", () => {
    const source = sourceOf("adapters/clock.ts");
    expect(source).not.toMatch(/dlopen|node:fs|Bun\.file|spawn/);
    expect(source.match(/^(?:export )?const \w+ = .*\.now\(/m)?.[0]).toBeUndefined();
    for (const own of ["adapters/linux/awake.ts", "adapters/windows/awake.ts"]) {
      expect(sourceOf(own).match(/^\S[^\n]*\bdlopen\(/m)?.[0]).toBeUndefined();
    }
  });

  // A library loaded at the top of a file is loaded by whatever imports the file: four files do it, and the rest
  // share them (`libsystem` is the one load of libSystem for the sysctl and the awake clock).
  test("a library is loaded at the top of a file only in these files", () => {
    expect(
      files
        .filter(({ source }) => /^\S[^\n]*\bdlopen\(/m.test(source))
        .map(({ name }) => name)
        .sort(),
    ).toEqual([
      "adapters/macos/libproc.ts",
      "adapters/macos/libsystem.ts",
      "adapters/macos/session.ts",
      "adapters/windows/win32.ts",
    ]);
  });

  // The network has one door. Asking which version is the latest and fetching its installer are courtesies
  // of two commands, and nothing that runs on every call of an agent may wait for them.
  const NETWORK =
    /\bfetch\(|node:(?:https?|http2|net|tls|dgram|dns)\b|\bBun\.(?:serve|connect|listen|udpSocket)\b|\bWebSocket\b|XMLHttpRequest/;
  test.each(files)(
    "$name has no network code, unless it is the adapter of the releases",
    ({ name, source }) => {
      if (name === "adapters/release.ts") return;
      expect(source.match(NETWORK)?.[0]).toBeUndefined();
    },
  );

  // Other roads to the network, or to a file that the reachability below cannot see.
  test.each(files)("$name has no other road to the network", ({ source }) => {
    expect(source.match(/\b(?:curl|wget|ssh|scp|telnet)\b/i)?.[0]).toBeUndefined();
    expect(source.match(/globalThis\s*(?:\[|\.\s*fetch)/)?.[0]).toBeUndefined();
    expect(
      source.match(/\bBun\s*\[|\bBun\.\$|\bFunction\s*\(|\beval\(|\brequire\(/)?.[0],
    ).toBeUndefined();
  });

  // A path that is not written in the code is a file the guard cannot follow: every `import(` is one `importsOf` reads.
  test.each(files)("$name writes the path of every dynamic import", ({ name, source }) => {
    expect((withoutComments(source).match(/\bimport\(/g) ?? []).length).toBe(
      importsOf(name).filter(({ form }) => form === "dynamic").length,
    );
  });

  // The files of a job are read in one place: `contentReader`, which every caller is given as a port. No turn can
  // answer for files it read some other way.
  test("only the reader of the files of a job calls contentOf", () => {
    expect(
      files
        .filter(({ source }) => /\bcontentOf\b/.test(source))
        .map(({ name }) => name)
        .sort(),
    ).toEqual(["adapters/git.ts", "app/content-reader.ts"]);
  });

  const ASKS = [
    "adapters/release.ts",
    "adapters/installer.ts",
    "app/latest-release.ts",
    "app/update-notice.ts",
    "cli/update.ts",
    "cli/update-notice.ts",
  ];

  test("the hook and the jobs of agents never reach the network", () => {
    for (const start of ["cli/hook.ts", "cli/run.ts"]) {
      expect([start, ASKS.filter((name) => reached(start).has(name))]).toEqual([start, []]);
    }
  });

  test("only the update and the notice of status use the adapter of the releases", () => {
    const users = files
      .filter(({ name }) => importsOf(name).some(({ path }) => path === "adapters/release.ts"))
      .map(({ name }) => name)
      .sort();
    expect(users).toEqual([
      "adapters/installer.ts",
      "app/latest-release.ts",
      "app/update-notice.ts",
      "cli/for-the-person.ts",
      "cli/update-notice.ts",
      "cli/update.ts",
    ]);
  });

  // The processes of a job are signalled and counted in the adapters: the rules above them ask, and
  // never name a process to stop. Only an adapter starts the guard of a container.
  test.each(files)("$name signals no process, unless it is an adapter", ({ name, source }) => {
    if (name.startsWith("adapters/")) return;
    expect(source.match(/\bprocess\.kill\(|\.kill\(/)?.[0]).toBeUndefined();
    // Only the command line names the hidden command.
    if (name !== "cli/commands.ts" && name !== "cli/guard.ts") {
      expect(source.match(/__guard/)?.[0]).toBeUndefined();
    }
  });

  // The program ends in one module, `cli/end-with.ts`, which takes an `Exit` and gives its status to the system. The
  // places that end it or set its status are refused by Biome (biome/no-loose-process.grit and no-exit-place.grit, over
  // src); this test adds a `process` imported (`node:process`). What the rules catch and what they do not try to stop
  // (the statuses nobody writes among it) is written once: the threat model in the header of tests/exit-rules.test.ts.
  // A screen never exits the process: how it was left is a fact that `main.ts` acts on.
  test.each(files)("$name imports no process module, unless it is cli/end-with.ts", ({ name }) => {
    if (name === "cli/end-with.ts") return;
    expect(
      importsOf(name)
        .map(({ specifier }) => specifier)
        .filter((specifier) => /^(?:node:)?process$/.test(specifier)),
    ).toEqual([]);
  });

  // The end module gives the system only the status of an `Exit`: its two exit places, to their end.
  test("cli/end-with.ts gives the system the status of an Exit and nothing else", () => {
    const source = sourceOf("cli/end-with.ts");
    expect(source.match(/\bprocess\.(?:exit(?:Code)?|reallyExit|abort)\b[^;]*/g)).toEqual([
      "process.exit(exit.status)",
      "process.exitCode = exit.status",
    ]);
  });

  // Who may end the program: `main.ts` after any command, and the guard, which ends with the status of its command.
  test("only main and the guard of `menisk run` import the module that ends the program", () => {
    expect(
      files
        .filter(({ name }) => importsOf(name).some(({ path }) => path === "cli/end-with.ts"))
        .map(({ name }) => name)
        .sort(),
    ).toEqual(["cli/guard.ts", "cli/main.ts"]);
  });

  // The status of a program that ran is made by the readers of its end: a file takes `PassedThrough` as a value (to
  // call `exited` or `signalled`) only if it is one of these. A type-only import is free. A bare, dynamic, namespace,
  // default, aliased or re-export import is a value import, so none of them gets round the list.
  const READERS_OF_AN_END: Record<string, { exited: number; signalled: number }> = {
    "adapters/installer.ts": { exited: 1, signalled: 0 },
    "adapters/posix/guard.ts": { exited: 1, signalled: 0 },
    "adapters/posix/start.ts": { exited: 1, signalled: 0 },
    "adapters/processes.ts": { exited: 1, signalled: 0 },
    "cli/terminal/screen.ts": { exited: 0, signalled: 2 },
  };
  const takesPassedThrough = ({ clause }: Import) => {
    if (clause === undefined) return true;
    if (/^type\b/.test(clause)) return false;
    if (!clause.startsWith("{")) return true;
    return clause
      .slice(1, -1)
      .split(",")
      .map((item) => item.trim())
      .some((item) => !item.startsWith("type ") && item.split(/\s+as\s+/)[0] === "PassedThrough");
  };
  test("only the readers of the end of a process take PassedThrough as a value", () => {
    expect(
      files
        .filter(({ name }) =>
          importsOf(name).some(
            (taken) => taken.path === "domain/exits.ts" && takesPassedThrough(taken),
          ),
        )
        .map(({ name }) => name)
        .sort(),
    ).toEqual(Object.keys(READERS_OF_AN_END).sort());
  });

  // Each reader makes a status in one place, and nowhere else: the count of its calls, spelled with a dot, `?.` or a key.
  test.each(files)(
    "$name makes the statuses of programs only where it reads their end",
    ({ name, source }) => {
      const calls = (member: string) =>
        source.match(
          new RegExp(`\\bPassedThrough\\s*(?:\\??\\.\\s*${member}\\b|\\[\\s*["'\`]${member})`, "g"),
        )?.length ?? 0;
      const allowed = READERS_OF_AN_END[name] ?? { exited: 0, signalled: 0 };
      expect({ exited: calls("exited"), signalled: calls("signalled") }).toEqual(allowed);
    },
  );

  // The numbers of the exit tables, and the success status, are named by the two files of the domain that hold them:
  // everything else gives a name of a table, never reads a number of it, so no file can compare a status with one.
  // What this does not see: `if (code)`, `case 0`, `-0`, `0x0`, `Object.is`, and a status copied into a variable of
  // another name; the plain compare with 0 below is the one cheap check that is left.
  const TABLES = /\b(?:EXIT_CODES|GUARD_EXIT_CODES|HOOK_EXIT_CODES|SUCCESS_STATUS)\b/;
  test.each(files)("$name does not name the tables of exit codes", ({ name, source }) => {
    if (["domain/exits.ts", "domain/exit-codes.ts"].includes(name)) return;
    expect(source.match(TABLES)?.[0]).toBeUndefined();
  });

  test.each(files)("$name does not compare a status with 0", ({ name, source }) => {
    if (name === "domain/exit-codes.ts") return;
    expect(
      source.match(/\b(?:status|code|exitCode)\b\s*(?:[!=]==?|[<>]=?)\s*0\b/)?.[0],
    ).toBeUndefined();
  });

  // The modes of the terminal have one door, which changes them at once: on macOS and Linux the call of the runtime
  // first waits until the terminal has read all that was written to it, for ever when it stopped reading, and no signal
  // is heard meanwhile. On Windows no call does better than the one of the runtime, which alone reads keys as typed.
  test.each(files)(
    "$name does not change the modes of the terminal by itself",
    ({ name, source }) => {
      expect(source.match(/\bstty\b/)?.[0]).toBeUndefined();
      if (name !== "adapters/windows/terminal-modes.ts") {
        expect(source.match(/\bsetRawMode\b/)?.[0]).toBeUndefined();
      }
      if (name === "adapters/posix/terminal-modes.ts") return;
      expect(source.match(/\btc[gs]etattr\b|\bcfmakeraw\b/)?.[0]).toBeUndefined();
    },
  );

  // That the terminal stopped taking output is a fact of the writer: the screen reads it to write no more and not to
  // stop there, and the exit of the program to leave at once. Nothing else keeps a copy of it or decides by it.
  test.each(files)(
    "$name reads whether the terminal is stalled only if it ends a screen or the program",
    ({ name, source }) => {
      if (["cli/main.ts", "cli/terminal/screen.ts", "cli/terminal/writer.ts"].includes(name))
        return;
      expect(source.match(/\bterminalStalled\b/)?.[0]).toBeUndefined();
    },
  );

  // What a job holds is one rule, `heldBy`: the members of a container, the memory and the stop of a command at a
  // terminal and the stop of a command left behind all ask it.
  test("every read of what a job holds goes through heldBy, and no tree is walked on the side", () => {
    expect(sourceOf("adapters/posix/sessions.ts")).toMatch(/heldBy\(/);
    // The memory of a command and the look of its stop.
    expect(sourceOf("adapters/processes.ts").match(/\bheldBy\(/g)).toHaveLength(2);
    expect(files.filter(({ source }) => /\bdescendantsOf\b/.test(source))).toEqual([]);
  });

  // What ends a job is one stop, `climb`: TERM, a look every `LOOK_EVERY` ms, KILL. Only it waits; each kind of
  // job only says how it is looked at and signalled. No other timer may be used to wait in a stop.
  test("every stop goes through the one ladder", () => {
    const TIMER = /\b(?:Bun\.sleep|setTimeout|setInterval|within)\(/;
    // Every file that waits on a timer, by name: a stop cannot be written with one of them anywhere else.
    const timers = files.filter(({ source }) => TIMER.test(source)).map(({ name }) => name);
    expect(timers.sort()).toEqual(Object.keys(WAITS).sort());
    // Of those, the one that starts a guard may only wait for its answer, never between two looks.
    expect(
      sourceOf("adapters/posix/start.ts").match(/\b(?:Bun\.sleep|setTimeout|setInterval)\(/)?.[0],
    ).toBeUndefined();
    for (const name of ["adapters/posix/start.ts", "adapters/posix/guard.ts"]) {
      expect(sourceOf(name)).toMatch(/\bclimb\(/);
    }
    expect(sourceOf("adapters/processes.ts").match(/\bclimb\(/g)).toHaveLength(1);
    // The sweep's stop and the one of a command at a terminal are the same function.
    const sweep = sourceOf("adapters/processes.ts").match(
      /export async function stopTree[\s\S]*?\n}\n/,
    )?.[0];
    expect(sweep).toMatch(/\bstopHeld\(/);
  });

  // A process is ended through `System.end`, which checks that it is still the one that was found. The signal
  // itself has one door, `signalTo` (stop.ts), which only the sessions of posix/ and a screen's own suspension
  // use besides; Windows ends a process in win32.ts, with the handle that `windowsEnd` checked.
  test("a process is signalled only through stop.ts, and ended on Windows only by win32.ts", () => {
    const uses = (call: RegExp) =>
      files.filter(({ source }) => call.test(source)).map(({ name }) => name);
    expect(uses(/\bprocess\.kill\(/)).toEqual(["adapters/stop.ts"]);
    expect(
      uses(/\bsignalTo\(/).filter(
        (name) => !/^adapters\/(posix\/|stop\.ts$|suspend\.ts$)/.test(name),
      ),
    ).toEqual([]);
    expect(uses(/\bTerminateProcess\b/)).toEqual(["adapters/windows/win32.ts"]);
  });

  // What both systems do alike is written once, in adapters/posix/, and only the two systems load it.
  test.each(files)("$name loads adapters/posix/ only as a system or as itself", ({ name }) => {
    const loads = importsOf(name).some(({ path }) => path?.startsWith("adapters/posix/"));
    const allowed = /^adapters\/(macos|linux|posix)\//.test(name);
    expect({ name, loads: loads && !allowed }).toEqual({ name, loads: false });
  });

  // The guard has no access to the queue: it reads one socket and the processes of its session.
  test("the guard never reaches the queue", () => {
    expect(
      ["adapters/queue-store.ts", "adapters/connections.ts"].filter((name) =>
        reached("adapters/posix/guard.ts").has(name),
      ),
    ).toEqual([]);
  });

  // A hook runs before every command of every agent: it reads the queue, and writes nothing to it.
  test("the hook reaches no code that writes to the queue or ends a place", () => {
    const writers = [
      "app/run-job.ts",
      "app/end-places.ts",
      "app/wait-for-turn.ts",
      "app/supervise.ts",
    ];
    expect(writers.filter((name) => reached("cli/hook.ts").has(name))).toEqual([]);
  });

  // What an agent reads is written by the wrapper, through forAgent: the guard tells it the facts over the socket.
  test("the guard writes nothing on a stream", () => {
    const source = sourceOf("adapters/posix/guard.ts");
    expect(source.match(/console\.|process\.std(?:out|err)|writeSync\(/)?.[0]).toBeUndefined();
  });

  // What only looks at the queue reads it with `readRuns`, which reads on a read connection, through `pastRuns`.
  // No other way in is taken: a `QueueStore` would write (create the file, and wait for a lock another
  // process holds) before every command, and `explain` runs nothing. The connection that does it is the one the
  // process holds, and no file but `connections.ts` opens a database.
  test.each(["cli/hook.ts", "cli/explain.ts"])(
    "%s reads the queue only through pastRuns",
    (entry) => {
      const own = new Set([
        "adapters/queue-store.ts",
        "adapters/connections.ts",
        "adapters/open-database.ts",
        "cli/past-runs.ts",
      ]);
      const opening = files
        .filter(({ name }) => reached(entry).has(name) && !own.has(name))
        .filter(
          ({ name, source }) =>
            /\bQueueStore\b|\bnew (Open)?Database\(/.test(source) || loads(name, "bun:sqlite"),
        )
        .map(({ name }) => name);
      expect(opening).toEqual([]);
      const taken = importsOf("cli/past-runs.ts").filter(
        ({ path }) => path === "adapters/queue-store.ts",
      );
      expect(taken.map(({ clause }) => clause)).toEqual(["{ openReading }"]);
      expect(sourceOf("cli/past-runs.ts")).toMatch(/\breadRuns\(/);
      expect(reached(entry).has("cli/past-runs.ts")).toBe(true);
    },
  );

  // Whether a system has containers is asked of one reader, `JobContainers`: no other code tests for their absence.
  test("System.containers is read only by adapters/containers.ts", () => {
    expect(
      files.filter(({ source }) => /\bsystem\.containers\b/.test(source)).map(({ name }) => name),
    ).toEqual(["adapters/containers.ts"]);
  });

  // The docs name what the code has: each method of the port, and each system that has a folder.
  const ARCHITECTURE = readFileSync(join(import.meta.dir, "..", "docs", "architecture.md"), "utf8");
  const portSource = sourceOf("domain/system.ts");
  /** The methods the port is known to have: a port read with fewer was read wrong. */
  const MIN_PORT_METHODS = 8;
  const methodsOfPort = [
    ...(portSource.split("export interface System {")[1] ?? "").matchAll(/^ {2}(\w+)[(:]/gm),
  ].map((one) => one[1] ?? "");

  test.each(methodsOfPort)("docs/architecture.md names the port method %s", (method) => {
    expect(ARCHITECTURE).toContain(`\`${method}\``);
  });

  test("the port has methods, so that the test above reads something", () => {
    expect(methodsOfPort.length).toBeGreaterThanOrEqual(MIN_PORT_METHODS);
  });

  test("the systems that docs/architecture.md names are the folders that exist", () => {
    const onDisk = new Set(
      files.flatMap(({ name }) => name.match(/^adapters\/(macos|linux|windows)\//)?.[1] ?? []),
    );
    const named = [...ARCHITECTURE.matchAll(/^- \w+ \(`adapters\/(\w+)`\)/gm)].map((one) => one[1]);
    expect(named.sort()).toEqual([...onDisk].sort());
  });

  // The machine is kept from idle sleep by one act: `menisk run` asks `System.keepAwake`, once, before it waits
  // for its turn (tests/cli/keep-awake.test.ts holds the behaviour). Only macOS holds it, with `caffeinate` for
  // idle sleep (never `-s`), and no power setting is changed.
  /** The files of src that a pattern is found in. */
  const naming = (word: RegExp) =>
    files
      .filter(({ source }) => word.test(source))
      .map(({ name }) => name)
      .sort();

  test("idle sleep is held in one place, by one caller, and no power setting is written", () => {
    expect(naming(/pmset|disablesleep/i)).toEqual([]);
    expect(naming(/caffeinate/)).toEqual(["adapters/macos/holder.ts"]);
    expect(naming(/systemd-inhibit/)).toEqual([]);
    // The system of each platform answers it, whatever it does: that is a pattern, not a list of names.
    const ANSWERS_IT = /^adapters\/(?:macos|linux|windows)\/system\.ts$/;
    expect(naming(/\bkeepAwake\(/).filter((name) => !ANSWERS_IT.test(name))).toEqual([
      "adapters/processes.ts", // the facade of the adapters
      "app/run-job.ts", // the only caller
      "domain/system.ts", // the port
    ]);
  });

  // A command is started below the screen through the port (`System.belowScreen`), by the two starts there are: beside
  // any container and in one. macOS and Linux put `nice` in front; only Windows reads and sets a priority of its own.
  // The byte order of what a system writes is said once, for every adapter that reads such bytes.
  test("a command is started below the screen in one place for each system, and the byte order is said in one", () => {
    expect(naming(/\bbelowScreen\.start\(/)).toEqual([
      "adapters/containers.ts",
      "adapters/processes.ts",
    ]);
    expect(naming(/\bniced\(/)).toEqual(["adapters/posix/below-screen.ts"]);
    expect(naming(/\b(?:set|get)Priority\b/)).toEqual(["adapters/windows/below-screen.ts"]);
    expect(naming(/\bconst LITTLE_ENDIAN\b/)).toEqual(["adapters/byte-order.ts"]);
  });

  // Two starts are compared in one place: `mayBeChildOf`, exact on BigInt. A FILETIME is above 2^53, where a Number
  // loses its last digits, and a second comparison would read it otherwise.
  test("two starts are compared only by mayBeChildOf", () => {
    const outside = files.filter(({ name }) => name !== "domain/processes.ts");
    const asked = (word: RegExp) =>
      outside.filter(({ source }) => word.test(source)).map(({ name }) => name);
    expect(asked(/\bstartedAt\(/)).toEqual([]);
    expect(asked(/\bstartOf\([^)]*\)\s*(?:<|>)=?(?!=)/)).toEqual([]);
  });

  // What is printed has one design: the blocks and the values of src/cli/terminal/ decide the padding, the
  // colour and the unit of everything. Nothing else pads, writes an escape sequence or rounds a number to
  // show it, measures it or cuts it. What an agent reads on stderr or in a hook answer goes through forAgent,
  // and so uses the units of the same home.
  const OF_THE_TERMINAL =
    /\.pad(?:Start|End)\(|\\x1b|\\u001b|\\u\{1b\}|\\e\[|fromCharCode\(\s*27|\.toFixed\(|\.toLocale\w*\(|Intl\.|" "\.repeat\(/;
  test.each(files)("$name draws nothing itself, unless it is the terminal", ({ name, source }) => {
    if (name.startsWith("cli/terminal/")) return;
    expect(source.match(OF_THE_TERMINAL)?.[0]).toBeUndefined();
  });

  // The renderers are the only code that knows how a Doc is drawn, and a command never loads them: it builds.
  test("only the terminal chooses a renderer", () => {
    const renderers = ["cli/terminal/person.ts", "cli/terminal/pipe.ts"];
    const users = files
      .filter(({ name }) => importsOf(name).some(({ path }) => renderers.includes(path ?? "")))
      .map(({ name }) => name)
      .sort();
    expect(users).toEqual(["cli/terminal/terminal.ts"]);
  });

  // A file of the queue has one connection per process, owned by `Connections`: nothing else opens a database, so
  // a second connection to a file cannot be made on the side. And a statement has one door, `OpenDatabase`, which
  // refuses a script and finalizes what it prepared: a file that cannot load `bun:sqlite` has no `Database`, so no
  // `query`, `prepare` or `run` of Bun's. The check is a regular expression, and says what it misses: it reads the
  // imports of the source, not what a file is handed.
  test("Bun's database is held by the door to its statements, which only the connections open", () => {
    const names = (pattern: RegExp) =>
      files.filter(({ source }) => pattern.test(source)).map(({ name }) => name);
    expect(files.map(({ name }) => name).filter((name) => loads(name, "bun:sqlite"))).toEqual([
      "adapters/open-database.ts",
    ]);
    expect(names(/\bnew Database\(/)).toEqual(["adapters/open-database.ts"]);
    expect(names(/\bnew OpenDatabase\(/)).toEqual(["adapters/connections.ts"]);
  });

  // Why a queue cannot be used is said in one sentence, built by `unusable`; why a path cannot be written is asked of
  // the system by `writeVerdict` alone.
  test("a database that cannot be used is said by one factory, and writing a path is asked in one place", () => {
    const names = (pattern: RegExp) =>
      files
        .filter(({ source }) => pattern.test(source))
        .map(({ name }) => name)
        .sort();
    expect(names(/\} cannot be used/)).toEqual(["adapters/database.ts"]);
    expect(names(/\bW_OK\b/)).toEqual(["adapters/posix/write-verdict.ts"]);
    expect(names(/\bopenStatus\b/)).toEqual([
      "adapters/windows/system.ts",
      "adapters/windows/win32.ts",
    ]);
    expect(names(/\.writeVerdict\(/)).toEqual(["adapters/database.ts"]);
  });

  // Only a connection reads what SQLite says of a failure: the stores and everything above ask what happened in the
  // words of the program (`LockBusy`, `FileGone`, `Unsupported`).
  test("a code of SQLite is read by the connection and its helpers, nowhere above", () => {
    const readers = files
      .filter(({ source }) => /SQLITE_|\bcodeOf\b|\bisBusy\b|\bisDeleted\b/.test(source))
      .map(({ name }) => name)
      .sort();
    expect(readers).toEqual(["adapters/connections.ts", "adapters/database.ts"]);
    // They read the number of a code, never the words of an error: words change with the version of SQLite.
    const wording = files.filter(
      ({ name, source }) => readers.includes(name) && /\.message\b|\bString\(/.test(source),
    );
    expect(wording.map(({ name }) => name)).toEqual([]);
  });

  // What Windows answers a call with is named where it is parsed, and nowhere else.
  test("an NTSTATUS is written in the Windows parser only", () => {
    const writers = files.filter(({ source }) => /\b0xc0[0-9a-f]{6}\b/i.test(source));
    expect(writers.map(({ name }) => name)).toEqual(["adapters/windows/parse.ts"]);
  });

  // A wait has one home, the table of acts: no file keeps a number of milliseconds of its own for the queue, and no
  // function takes one with a default. The few that take the wait of an attempt are the ones that wait.
  test("a wait for the queue is written in the table of acts only", () => {
    const waiting = files
      .filter(({ source }) => /\bwait\??: number/.test(source))
      .map(({ name }) => name);
    expect(waiting.sort()).toEqual([
      "adapters/connections.ts",
      "adapters/within.ts",
      "domain/acts.ts",
    ]);
    expect(
      files
        .filter(({ source }) => /\bwait\s*=\s*\d|\bwait\?:/.test(source))
        .map(({ name }) => name),
    ).toEqual([]);
    expect(
      files
        .filter(({ source }) => /export const \w*WAIT\b/.test(source))
        .map(({ name }) => name)
        .sort(),
    ).toEqual(["cli/terminal/screen.ts", "domain/acts.ts"]);
  });

  // An act is given, never a number: what a store or an executor takes is the act or the attempt it made.
  // It looks at the first argument of the call only, which is where the act or the attempt is.
  test("no executor or store is called with a number for an act", () => {
    const calls = /\b(?:readAct|writeAct|readRuns|whileBusy|blocking|performed)\(\s*(?:\d|"|\{)/;
    expect(files.filter(({ source }) => calls.test(source)).map(({ name }) => name)).toEqual([]);
  });

  // The program makes its acts and its connections once, in `process-acts.ts`; a test makes them through
  // `testActs` and `simulatedProcess`, so that what a test builds is built the way the program's are.
  test("acts and connections are made in one place for the program and one for the tests", () => {
    const makers = (pattern: RegExp, from: { name: string; source: string }[]) =>
      from
        .filter(({ name }) => name !== "architecture.test.ts")
        .filter(({ source }) => pattern.test(source))
        .map(({ name }) => name)
        .sort();
    expect(makers(/\bnew Acts\b/, files)).toEqual(["cli/process-acts.ts"]);
    expect(makers(/\bnew Connections\(/, files)).toEqual(["cli/process-acts.ts"]);
    expect(makers(/\bnew Acts\b/, testFiles)).toEqual(["support.ts"]);
    expect(makers(/\bnew Connections\(|\bextends Connections\b/, testFiles)).toEqual([
      "support.ts",
    ]);
  });

  // Windows reads another variable for the home, and starts no script by its first line: a test that spells either
  // by hand runs on the home of the machine, or not at all.
  test("a child is given its home, and Menisk is run, by their one helper", () => {
    const spelling = (pattern: RegExp) =>
      testFiles
        .filter(({ name, source }) => name !== "architecture.test.ts" && pattern.test(source))
        .map(({ name }) => name)
        .sort();
    // The second one gives a variable of a command that is only read, to no process.
    expect(spelling(/\bHOME:/)).toEqual(["children.ts", "domain/workers.test.ts"]);
    expect(spelling(/\[MAIN\b/)).toEqual(["cli/machine.ts"]);
  });

  // A list of words that must never appear here. It lives in the clone's own git folder, shared by its
  // worktrees, never committed and never in Menisk's data folder.
  test("no word of the private list appears", async () => {
    const ROOT = join(SRC, "..");
    const common = await new Response(
      Bun.spawn(["git", "-C", ROOT, "rev-parse", "--path-format=absolute", "--git-common-dir"], {
        stdout: "pipe",
      }).stdout,
    ).text();
    const list = join(common.trim(), "private-words.txt");
    if (!existsSync(list)) return;
    const words = readFileSync(list, "utf8").split("\n").filter(Boolean);
    const tracked = await new Response(
      Bun.spawn(["git", "-C", ROOT, "ls-files", "-z"], { stdout: "pipe" }).stdout,
    ).text();
    const author = await new Response(
      Bun.spawn(["git", "-C", ROOT, "config", "user.email"], { stdout: "pipe" }).stdout,
    ).text();
    const texts = tracked
      .split("\0")
      .filter((name) => name && existsSync(join(ROOT, name)))
      .map((name) => [name, `${name}\n${readFileSync(join(ROOT, name), "utf8")}`] as const);
    const named = [...texts, ["the author of the commits", author] as const].filter(([, text]) =>
      words.some((word) => text.toLowerCase().includes(word.toLowerCase())),
    );
    expect(named.map(([name]) => name)).toEqual([]);
  });
});

describe("the record of waits", () => {
  const RULES_OF_IT = "domain/wait-record.ts";
  const ADAPTER = "adapters/wait-record.ts";
  const FOLDER = "cli/wait-record-folder.ts";
  const PROGRAM = "cli/process-acts.ts";

  // Nothing of it is ever said: the script, which is not part of the program, is the one reader that prints.
  test.each([RULES_OF_IT, ADAPTER, FOLDER, PROGRAM])("%s writes on no stream", (name) => {
    expect(
      withoutComments(sourceOf(name)).match(/console|process\.std(?:out|err)|\bsay\b/)?.[0],
    ).toBeUndefined();
  });

  test("its folder, its append and its limits each have one home", () => {
    expect(holding(/\bWAIT_RECORD_FOLDER\b/)).toEqual([FOLDER, RULES_OF_IT]);
    expect(holding(/\bhomedir\b/)).not.toContain(ADAPTER);
    expect(holding(/\bappendFileSync\b/)).toEqual([ADAPTER]);
    for (const limit of [
      "RECORD_VERSION",
      "RECORD_DAYS",
      "RECORD_FILE_BYTES",
      "FLUSH_EVERY",
      "WAIT_BOUNDS",
    ]) {
      expect([limit, holding(new RegExp(`\\b(?:const|let)\\s+${limit}\\b`))]).toEqual([
        limit,
        [RULES_OF_IT],
      ]);
    }
  });

  test("it never touches the queue, and its adapter does nothing when loaded", () => {
    const queue = [
      "adapters/database.ts",
      "adapters/connections.ts",
      "adapters/queue-store.ts",
      "adapters/usage-store.ts",
    ];
    expect(queue.filter((name) => reached(ADAPTER).has(name))).toEqual([]);
    expect(
      sourceOf(ADAPTER).match(
        /^\S[^\n]*\b(?:mkdir|appendFile|writeFile|readFile|readdir|rm|unlink|stat|exists|open)Sync\(/m,
      )?.[0],
    ).toBeUndefined();
  });

  test("the script holds no rule of its own: it reads through the domain", () => {
    const script = "scripts/wait-record.ts";
    const source = readFileSync(join(SRC, "..", script), "utf8");
    const taken = importsIn(script, source);
    expect(
      taken.filter(
        ({ specifier, path }) =>
          !specifier.startsWith("node:") &&
          !path?.startsWith("src/domain/") &&
          path !== `src/${FOLDER}`,
      ),
    ).toEqual([]);
    const rules = taken.find(({ path }) => path === `src/${RULES_OF_IT}`)?.clause ?? "";
    for (const rule of ["decodeLine", "filesAsOf", "mergedByBudget", "quantileOf"]) {
      expect([rule, new RegExp(`\\b${rule}\\b`).test(rules)]).toEqual([rule, true]);
    }
    expect(
      files.filter(({ name }) =>
        importsOf(name).some(({ specifier }) => specifier.includes("scripts/")),
      ),
    ).toEqual([]);
  });

  // One way in: the act sees its own outcome, `Acts` alone counts it and writes, and never at the cost of the work.
  test("an act is counted and written each in one place", () => {
    expect(holding(/\brecord\.add\(/)).toEqual(["domain/acts.ts"]);
    expect(holding(/\bfunction quietly\b/)).toEqual(["domain/quietly.ts"]);
    expect(holding(/process\.(?:on|once)\(\s*["']exit["'][^;]*\.flush\(/)).toEqual([PROGRAM]);
  });

  // What an act counts is what its attempts saw of the lock: no executor and no caller reads it off an error.
  test("a refused lock is known by the act alone, and worded by its connection", () => {
    expect(holding(/instanceof LockBusy\b/)).toEqual(["adapters/connections.ts", "domain/acts.ts"]);
    expect(holding(/instanceof\b/).filter((name) => name === "app/while-busy.ts")).toEqual([]);
  });

  // The hook runs before every command of every agent, and `explain` only reads: they load nothing of the record.
  test("what keeps no record never loads the adapter, which the program loads only when it records", () => {
    for (const start of ["cli/hook.ts", "cli/refusal.ts", "cli/guard.ts", "cli/explain.ts"]) {
      const loaded = reached(start, ({ form }) => form !== "dynamic");
      expect([start, loaded.has(ADAPTER)]).toEqual([start, false]);
    }
    const takers = files.flatMap(({ name }) =>
      importsOf(name)
        .filter(({ path }) => path === ADAPTER)
        .map(({ form }) => [name, form]),
    );
    expect(takers).toEqual([[PROGRAM, "dynamic"]]);
  });
});

describe("the day", () => {
  const NUMBER = String.raw`\d[\d_]*(?:e\d+)?`;
  const PRODUCT = new RegExp(`(?<![\\w.])${NUMBER}(?:\\s*\\*\\s*${NUMBER})*`, "g");

  const productOf = (product: string) =>
    product.split("*").reduce((all, part) => all * Number(part.replaceAll("_", "")), 1);

  /** Whether a code writes a number of days in numbers, as one literal or as a product of literals. */
  const writesADay = (code: string) =>
    [...code.matchAll(PRODUCT)].some(([product]) => {
      const value = productOf(product);
      return value > 0 && value % DAY === 0;
    });

  test("is seen in every way of writing it", () => {
    for (const code of [
      "86_400_000",
      "86400000",
      "864e5",
      "24 * 3_600_000",
      "const a = 60 * 60 * 24 * 1000;",
      "7 * 24 * 3_600_000",
    ]) {
      expect([code, writesADay(code)]).toEqual([code, true]);
    }
    for (const code of ["3_600_000", "24 * 60 * 1000", "v186400000", "1.86400000"]) {
      expect([code, writesADay(code)]).toEqual([code, false]);
    }
  });

  test("is written in domain/day.ts only", () => {
    expect(
      files.filter(({ source }) => writesADay(withoutComments(source))).map(({ name }) => name),
    ).toEqual(["domain/day.ts"]);
  });
});
