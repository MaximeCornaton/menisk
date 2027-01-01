import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join, normalize } from "node:path";
import { SHOWN } from "../site/build/shown.ts";
import { CLAUDE_CODE } from "../src/adapters/agents/claude.ts";
import { AGENTS, type Agent } from "../src/adapters/agents/index.ts";
import { DAY } from "../src/domain/units.ts";
import { flagsOfShebang } from "./shebang.ts";
import { readSourceTree } from "./source-tree.ts";

const SRC = join(import.meta.dir, "..", "src");
const TESTS = import.meta.dir;
const { files, sourceOf, derive } = readSourceTree(SRC, "src", (name) => name.endsWith(".ts"));
/** The site as it is written, what a build leaves in `dist/` apart. */
const site = readSourceTree(join(import.meta.dir, "..", "site"), "site", (name) =>
  /^(?!dist\/).*\.(ts|html)$/.test(name),
);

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
        path: specifier.startsWith(".") ? normalize(join(dirname(name), specifier)) : undefined,
        clause: form === "static" ? clause.trim() : undefined,
        keyword: keyword === "export" ? "export" : "import",
        form,
      }),
    ),
  );
}

/**
 * Whether an import takes types alone, so that nothing of it runs: the word `type` before what it takes, which a
 * default name that is or starts with that word is not.
 */
const isTypeOnly = ({ clause }: Import) => /^type(?:\s*[{*]|\s+[\w$])/.test(clause ?? "");

/** Every import of a file of `src`, read once when the file loads. */
const importsOf = derive(({ name, source }) => importsIn(name, source));

/** Whether a file of `src` loads a module that is not of `src`, by its name, in any form of import. */
const loads = (name: string, module: string) =>
  importsOf(name).some(({ specifier }) => specifier === module);

/** Whether a file of `src` imports the file `path` of `src`, however its specifier writes it. */
const takes = (name: string, path: string) => importsOf(name).some((taken) => taken.path === path);

const { files: testFiles } = readSourceTree(TESTS, "tests", (name) => name.endsWith(".ts"));

/** This file, which holds the examples that its guards refuse. */
const THIS_FILE = basename(import.meta.path);
/** A trap set by a shell script. */
const SETS_A_TRAP = /\btrap\s+(?:\S.*\s)?(?:SIG)?(?:TERM|HUP|INT|QUIT|EXIT|\$\{?\w+)\b/;
/** The `setUp` of a ready script written as a string, up to the quote that closes it. */
const SET_UP = /\bsetUp:\s*(["'`])(?:(?!\1).)*/g;

/**
 * The lines of a source, comments left out, that set a trap elsewhere than in the `setUp` of a ready script
 * (`ready-script.ts`): only there is a trap in place before the script says it is ready. A `setUp` may have its string
 * on the line after its name. Perl's `$SIG{TERM}` is the same act, and is not guarded.
 */
const strayTraps = (source: string) => {
  const code = withoutComments(source);
  // Each `setUp` is taken out, its line ends kept: a line of what is left has the number of the line it was.
  const outside = code.replace(SET_UP, (setUp) => setUp.replace(/[^\n]/g, "")).split("\n");
  return code.split("\n").filter((_, at) => SETS_A_TRAP.test(outside[at] ?? ""));
};

/** The folder of the queue adapter, and its facade. */
const QUEUE_ADAPTER = "adapters/queue/";
const queueFiles = files.filter(({ name }) => name.startsWith(QUEUE_ADAPTER));
const QUEUE_FACADE = `${QUEUE_ADAPTER}queue-store.ts`;
/** The one ladder that every stop climbs. */
const STOP_LADDER = "adapters/stop.ts";

/** The word that names an agent wherever it is written: that of the variable which says where its folder is. */
const wordOf = ({ folderVariable }: Agent) => folderVariable.split("_", 1).join("");
/** Any of `agents`, by its word. */
const namesOneOf = (agents: readonly Agent[]) => new RegExp(agents.map(wordOf).join("|"), "i");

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

/** The modules of the program's `cli/` that the pages of the site import, by their name in `src`. */
const takenByPages = () => {
  const site = join(import.meta.dir, "..", "site");
  // What builds the site runs on Bun beside the pages, and is no part of them.
  const pages = readSourceTree(site, "site", (name) => /^(?!(kit\/)?build[./]).*\.ts$/.test(name));
  return pages.files.flatMap(({ name, source }) =>
    importsIn(name, source).flatMap(({ specifier }) => {
      const path = normalize(join("site", dirname(name), specifier));
      return path.startsWith("src/cli/") ? [path.slice("src/".length)] : [];
    }),
  );
};

/** The names of the files whose code, comments left out, holds what `pattern` says. */
const holding = (pattern: RegExp, among = files) =>
  among.filter(({ source }) => pattern.test(withoutComments(source))).map(({ name }) => name);

/** Each match of `pattern` (a global one) inside a string of these files, after the name of its file. */
const inStrings = (pattern: RegExp, among: typeof files) =>
  among.flatMap(({ name, source }) =>
    [...source.matchAll(STRING_OR_COMMENT)]
      .flatMap(([, text = ""]) => [...text.matchAll(pattern)])
      .map(([match]) => `${name}: ${match}`),
  );

/** The file of each match of `pattern` (a global one) in the code, comments left out: two calls of a file are two. */
const calls = (pattern: RegExp) =>
  files.flatMap(({ name, source }) =>
    (withoutComments(source).match(pattern) ?? []).map(() => name),
  );

/** The queued form typed in a source, by its words or by their names, where `queuedCaller` gives it. */
const QUEUED_BY_HAND =
  /(?:\bmenisk|\$\{MENISK\}) run\s+-|\$\{QUEUE_COMMAND\}\s+-| run --[\s`"']|["'`>]menisk run\b|(?:without|behind) menisk run/;
/** The table that says where jobs keep their processes, and a query of it. */
const CONTAINERS = "job_container";
const ASKS_CONTAINERS = new RegExp(`\\b(?:from|join)\\s[\\w\\s,."\`[]*?\\b${CONTAINERS}\\b`, "i");

/** What each layer may import, besides itself. The domain holds the rules and touches nothing. */
const ALLOWED: Record<string, { layers: string[]; runtime: boolean }> = {
  domain: { layers: [], runtime: false },
  adapters: { layers: ["domain"], runtime: true },
  app: { layers: ["domain", "adapters"], runtime: false },
  cli: { layers: ["domain", "adapters", "app"], runtime: true },
};

// A page runs in a browser: what it takes of `cli/` to write what the program prints reaches, at run time, the rules and
// the drawing alone, never the outside world.
test("what the pages of the site take of cli/ is pure", () => {
  const doors = [...new Set(takenByPages())];
  expect(doors).toContain("cli/queue-blocks.ts");
  const run = (taken: Import) => !isTypeOnly(taken);
  const reachedByPages = doors.flatMap((door) => [...reached(door, run)]);
  const impure = [...new Set(reachedByPages)].filter(
    (name) =>
      !/^(cli|domain)\//.test(name) ||
      importsOf(name).some((taken) => run(taken) && taken.path === undefined) ||
      /\b(?:Bun|process)\./.test(withoutComments(sourceOf(name))),
  );
  expect(impure).toEqual([]);
});

// A test that runs a page registers what makes that module, in its first lines: its imports have run by then. One that
// loads it earlier passes only behind another test that registered it in the same process. Dynamic imports are left
// out: the reader cannot tell one at the top of a file from one in the body of a test, so a top-level
// `await import(...)` of such a module passes.
test("no test loads, before it runs, a module that the build makes", () => {
  const root = join(import.meta.dir, "..");
  const importsAt = new Map<string, Import[]>();
  const taken = (name: string): Import[] => {
    const known = importsAt.get(name);
    if (known) return known;
    const read = name.endsWith(".ts")
      ? importsIn(name, readFileSync(join(root, name), "utf8")).filter(
          (one) => one.form !== "dynamic" && !isTypeOnly(one),
        )
      : [];
    importsAt.set(name, read);
    return read;
  };
  const loadedBy = (start: string) => {
    const seen = new Set([start]);
    // A set gives what is added to it while it is read.
    for (const name of seen) for (const { path } of taken(name)) if (path) seen.add(path);
    return [...seen].flatMap(taken).map(({ specifier }) => specifier);
  };
  const early = testFiles
    .map(({ name }) => join("tests", name))
    .filter((name) => loadedBy(name).includes(SHOWN));
  expect(early).toEqual([]);
});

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

  test("types alone are told from a default name that is or starts with the word", () => {
    const told = (clause: string) =>
      importsIn("cli/fixture.ts", `import ${clause} from "./a.ts";`).map(isTypeOnly);
    for (const clause of ["type { A }", "type{ A }", "type A", "type * as a"])
      expect([clause, told(clause)]).toEqual([clause, [true]]);
    for (const clause of ["typed", "type", "type, { a }", "{ type A, b }"])
      expect([clause, told(clause)]).toEqual([clause, [false]]);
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
    "cli/token-advice.ts",
    "cli/tokens.ts",
    "domain/prices.ts",
  ]);
  test.each(files)("$name names no coding agent", ({ name, source }) => {
    if (name.startsWith("adapters/agents/")) return;
    const refused = READS_CLAUDE_FILES.has(name)
      ? AGENTS.filter((agent) => agent !== CLAUDE_CODE)
      : AGENTS;
    expect(source.match(namesOneOf(refused))?.[0]).toBeUndefined();
  });

  // Bun.spawnSync loses the output of a command now and then, and blocks the process it runs in.
  test.each(files)("$name starts no process synchronously", ({ source }) => {
    expect(source).not.toMatch(/(spawn|exec|execFile)Sync/);
  });

  // A thread that sleeps answers nothing: no signal, no timer, no key. A sweep waits for no second step, it makes it
  // at a later sweep. The one wait that holds the thread is that of SQLite for a lock, whose length each act names.
  test.each(files)("$name never puts its thread to sleep", ({ source }) => {
    expect(source).not.toMatch(/\bsleepSync\b|\bAtomics\.wait\b/);
  });

  // The current folder can be lost under a running program, and reading it then throws: one reader says it.
  test("only adapters/folder.ts reads the current folder", () => {
    // `resolve(".")` reads it too. `resolve()` is left out: it also ends a promise.
    expect(holding(/\bprocess\.cwd\b|\bresolve\(["'`]\.?["'`]\)/)).toEqual(["adapters/folder.ts"]);
  });

  // Three places choose the system: the rest asks `system`, reads the awake clock through `clock` or takes the
  // terminal through `terminalModes`, and cannot tell macOS from Linux. The awake clock has a chooser of its own, since
  // `system` is loaded by the code that waits on it, and so have the modes of the terminal, which only a screen needs.
  test.each(files)("$name reaches into a system only through adapters/system.ts", ({ name }) => {
    const own = name.match(/^adapters\/(macos|linux)\//)?.[1];
    const choosers = ["adapters/system.ts", "adapters/awake.ts", "adapters/terminal-modes.ts"];
    const allowed = choosers.includes(name) ? ["macos", "linux"] : own ? [own] : [];
    const reached = importsOf(name).map(
      ({ path }) => path?.match(/^adapters\/(macos|linux)\//)?.[1],
    );
    expect(reached.filter((system) => system !== undefined && !allowed.includes(system))).toEqual(
      [],
    );
  });

  // One place reads which system this is, so the choosers cannot disagree.
  test.each(files)(
    "$name reads process.platform only in adapters/platform.ts",
    ({ name, source }) => {
      if (name === "adapters/platform.ts") return;
      expect(
        source.match(/\bprocess\.platform\b|\bos\.platform\(|\bplatform\(\)/)?.[0],
      ).toBeUndefined();
    },
  );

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
  // that `clock` tells, the pause before a pipe with no room is tried again, the end of a process whose job is over, or
  // the period of a sampling or of a screen. A file that is not `raw` may only call `within`. None of them ends a job by
  // itself.
  const WAITS: Record<string, { why: string; raw: boolean }> = {
    "adapters/ask-program.ts": { why: "the limit of one question to a program", raw: false },
    "adapters/posix/start.ts": { why: "the wait for the guard to say it is ready", raw: false },
    "adapters/release.ts": { why: "the limit of one request for a release", raw: false },
    "adapters/stop.ts": { why: "the ladder", raw: true },
    "adapters/whole-write.ts": {
      why: "the pause before a pipe with no room is tried again",
      raw: true,
    },
    "adapters/within.ts": { why: "the timer `within` is made of", raw: true },
    "app/next-poll.ts": {
      why: "the wait between two asks of a job that waits, or of a row to leave",
      raw: false,
    },
    "app/supervise.ts": { why: "the time limit and the last wait of a job", raw: true },
    "app/while-busy.ts": {
      why: "the pause between the tries of a yielding act, which waits for the queue",
      raw: true,
    },
    "cli/end-with.ts": {
      why: "the end of a process that a signal asked to end and that only a reader keeps: its job is over",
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
    expect(files.filter(({ source }) => RAW_TIMER.test(source)).map(({ name }) => name)).toEqual(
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
      files.filter(({ source }) => /\bwaitUpTo\(/.test(source)).map(({ name }) => name),
    ).toEqual(["adapters/connections.ts", "adapters/open-database.ts"]);
  });

  // A hook loads the clock, and reads it only once it opens the queue or asks git: the read of the awake clock is made by the
  // first `now`, and the C library of Linux is bound by it too.
  test("loading the clock reads nothing and opens no library", () => {
    const source = sourceOf("adapters/clock.ts");
    expect(source).not.toMatch(/dlopen|node:fs|Bun\.file|spawn/);
    expect(source.match(/^(?:export )?const \w+ = .*\.now\(/m)?.[0]).toBeUndefined();
    const linux = sourceOf("adapters/linux/awake.ts");
    expect(linux.match(/^\S[^\n]*\bdlopen\(/m)?.[0]).toBeUndefined();
  });

  // A library loaded at the top of a file is loaded by whatever imports the file: three files do it, and the rest
  // share them (`libsystem` is the one load of libSystem for the sysctl and the awake clock).
  test("a library is loaded at the top of a file only in these files", () => {
    expect(
      files.filter(({ source }) => /^\S[^\n]*\bdlopen\(/m.test(source)).map(({ name }) => name),
    ).toEqual([
      "adapters/macos/libproc.ts",
      "adapters/macos/libsystem.ts",
      "adapters/macos/session.ts",
    ]);
  });

  test("what time removes is removed in one place", () => {
    // A statement of SQL, in any of the three quotes, that deletes by a column of a time.
    const byTime = /delete\s+from\s[^"`]*?\bwhere\b[^"`]*?\b(?:at|\w+_at)\s*(?:[<>=]|between\b)/i;
    expect(holding(byTime)).toEqual(["adapters/queue/queue-schema.ts"]);
  });

  // `removeStale` names its table in a variable, so a statement that names `history` or `pass` is another way out of
  // them, whatever its condition. One is wanted: a check that fails takes its pass back.
  test("a row of the history or a pass leaves by removeStale alone, forgetPass apart", () => {
    const named = /delete\s+from\s+(?:history|pass)\b[^"'`]*/gi;
    const statements = files.flatMap(({ name, source }) =>
      [...withoutComments(source).matchAll(named)].map(([statement]) => `${name}: ${statement}`),
    );
    expect(statements).toEqual(["adapters/queue/passes.ts: delete from pass where content = ?"]);
  });

  // A pid says something in one view of the processes (`judges`): `rowsOf` reads the rows of `job` and gives the judged
  // ones alone. Another statement that names the table is looked at before it joins this list.
  test("the strings of the queue that name the table of jobs are these", () => {
    // From the word before the name. A name written out is in a string, whatever joins, quotes or cuts the statement;
    // SQLite reads it in any case.
    expect(inStrings(/(?:\S+ )?\S*\bjob\b[^\n]*/gi, queueFiles)).toEqual([
      `adapters/queue/jobs.ts: from job \${where}\``,
      'adapters/queue/jobs.ts: from job where id = ?"',
      "adapters/queue/jobs.ts: into job (pid, born, session, class, task, line, folder, content, priority,",
      'adapters/queue/jobs.ts: from job)"',
      'adapters/queue/jobs.ts: from job)"',
      'adapters/queue/jobs.ts: "update job set started_at = ?, started_awake = ?, cost = ? where id = ?"',
      'adapters/queue/jobs.ts: "update job set command_pid = ?, command_born = ? where id = ?"',
      'adapters/queue/queue-schema.ts: "job"',
      "adapters/queue/queue-schema.ts: exists job (",
      "adapters/queue/queue-schema.ts: select 'job', cast(unixepoch('subsec') * 1000 as integer)",
      "adapters/queue/queue-schema.ts: = 'job')`",
    ]);
  });

  // Such a statement is not seen by the list above: the tables that the queue takes from a variable are these.
  test("the statements of the queue that take their table from a variable are these", () => {
    const taken =
      /\b(?:from|join|into|update)\s+(?:[\w.]+(?:\s+\w+)?\s*,\s*)*(?:\w+\.)?["'`[]?\$\{[^}]*\}/gi;
    expect(inStrings(taken, queueFiles)).toEqual([
      `adapters/queue/history.ts: from \${SESSION.table}`,
      `adapters/queue/history.ts: from \${SESSION.table}`,
      `adapters/queue/queue-schema.ts: from \${table}`,
      `adapters/queue/queue-schema.ts: from \${table}`,
      `adapters/queue/queue-schema.ts: from \${table}`,
      `adapters/queue/queue-schema.ts: into \${table}`,
      `adapters/queue/queue-schema.ts: from \${table}`,
    ]);
  });

  // Between two asks there is one wait, `next-poll.ts`, the one place that listens for the stop of a job that waits.
  // `supervise.ts` listens for the stop of a command that runs, and `run.ts` for one that nothing waits for any more:
  // the command has ended, and only the reader of the last messages keeps the process.
  test("the wait between two asks has one home", () => {
    // Nobody else times a pause by `POLL`, or by the rule of the place.
    expect(holding(/\b(?:POLL|pauseBeforeAsk)\b/)).toEqual(["app/next-poll.ts", "domain/queue.ts"]);
    expect(holding(/\bstopped\.then\(/)).toEqual([
      "app/next-poll.ts",
      "app/supervise.ts",
      "cli/run.ts",
    ]);
  });

  // biome-ignore-start lint/suspicious/noTemplateCurlyInString: the sources of other files
  test.each([
    '"menisk run"',
    '"menisk run -- npm test"',
    '"$ menisk run --cost 4 -- npm test"',
    "<code>menisk run --cost 4 -- npm test</code>",
    "`${MENISK} run --cost 1000 --`",
    "`${program} run -- ${line}`",
    "`${QUEUE_COMMAND} --`",
    "<code>menisk run …</code>",
    '"asked again without menisk run"',
  ])("the queued form typed by hand is seen in %s", (source) => {
    expect(source).toMatch(QUEUED_BY_HAND);
  });
  // biome-ignore-end lint/suspicious/noTemplateCurlyInString: the sources of other files

  test("the queued form is written in one place, the site included", () => {
    expect(holding(QUEUED_BY_HAND)).toEqual([]);
    expect(holding(QUEUED_BY_HAND, site.files)).toEqual([]);
    // The verb alone is all it takes to put the form together: one rule asks for it besides, to know a command by it.
    expect(holding(/\bQUEUE_VERB\b/)).toEqual(["domain/default-rules.ts", "domain/queued-form.ts"]);
    expect(holding(/\bQUEUE_VERB\b/, site.files)).toEqual([]);
    expect(holding(/startsWith\(`\$\{\w+\} `\)/)).toEqual(["domain/queued-form.ts"]);
  });

  // What an agent is told of a command is decided by `domain/advice.ts` alone: a command of the program only says it.
  test("no command of the program decides what an agent is told of a command", () => {
    expect(
      holding(/\b(?:isRefused|isBehind|adviceOf\w*)\(/).filter((name) => name.startsWith("cli/")),
    ).toEqual([]);
  });

  // Two readers of one file once had two answers to a wrong one, and a command that read it twice.
  test("the rules of this machine are found, read and asked for through one owner", () => {
    expect(holding(/["'`/]rules\.json["'`]/)).toEqual(["cli/machine-rules.ts"]);
    expect(holding(/\breadRules\b/)).toEqual(["adapters/rules-file.ts", "cli/machine-rules.ts"]);
    expect(holding(/\bparseRules\b/)).toEqual([
      "adapters/rules-file.ts",
      "adapters/rules-format.ts",
    ]);
    // One call for each command of the program: what a command reads, it hands on.
    expect(calls(/\bmachineRules\(/g)).toEqual([
      "cli/explain.ts",
      "cli/hook.ts",
      "cli/rules-notice.ts",
      "cli/run.ts",
    ]);
    // Who has its path can read it: each call that asks for the path, to show it or to hand it to this owner.
    expect(calls(/\brulesFile\(/g)).toEqual([
      "cli/explain.ts",
      "cli/machine-rules.ts",
      "cli/rules-notice.ts",
      "cli/status.ts",
      "cli/status.ts",
    ]);
  });

  // Working out the caller searches the PATH: a command whose answer writes no reason does not pay for it.
  test("the caller is worked out only where a reason is written", () => {
    expect(calls(/\bcallerOf\(/g)).toEqual(["cli/explain.ts", "cli/refusal.ts"]);
  });

  // A module that loads its way back to itself, at once or later, is two modules that are one.
  test("no file of src imports its way back to itself", () => {
    const runs = (taken: Import) => !isTypeOnly(taken) && !taken.specifier.endsWith(".json");
    const circling = files.filter(({ name }) =>
      importsOf(name).some(
        (taken) => taken.path !== undefined && runs(taken) && reached(taken.path, runs).has(name),
      ),
    );
    expect(circling.map(({ name }) => name)).toEqual([]);
  });

  // The hook runs before every command: what a light one loads draws nothing, and reads no table of rules.
  test("the hook loads no drawing and no table of rules before it needs them", () => {
    const atOnce = reached(
      "cli/hook.ts",
      (taken) => taken.form !== "dynamic" && !isTypeOnly(taken),
    );
    const late = ["cli/terminal/blocks.ts", "adapters/rules-format.ts", "domain/default-rules.ts"];
    expect(late.filter((name) => atOnce.has(name))).toEqual([]);
  });

  // `install.sh` is held to them by its own test.
  test("the places of Menisk on disk are written in one place", () => {
    expect(holding(/["'`~/]\.(?:local|menisk)(?=[/"'`])/)).toEqual(["domain/places.ts"]);
  });

  // A file made under one name and looked for under another would be left behind, and never told of.
  test("the name of what is put beside a file of the person is written once", () => {
    expect(calls(/\.menisk-/g)).toEqual(["adapters/private-file.ts"]);
  });

  // A job that lives leaves the queue by one act, and every run is started by one code.
  test("a row is left in one place, and a command is launched in one place", () => {
    expect(calls(/\bacts\.run\("leave"/g)).toEqual(["app/leave-queue.ts"]);
    expect(calls(/(?<!function )\b(?:launch|startInContainer)\(/g)).toEqual([
      "app/start-command.ts",
      "app/start-command.ts",
    ]);
    expect(calls(/the queue has not recorded this job/g)).toEqual(["app/not-recorded.ts"]);
  });

  // The variables of a job are named once. Whether a row runs is the sweep's to say, and whether a `menisk run`
  // lives is the mark's: nothing else asks the system who lives.
  test("the variables of a job are named once, and what asks who lives is listed", () => {
    expect(holding(/"MENISK_(?:JOB|RUN)"/)).toEqual(["domain/queue.ts"]);
    expect(holding(/(?<!function )\blivingAmong\(/)).toEqual([
      "app/end-places.ts",
      "app/job-mark.ts",
    ]);
    expect(holding(/(?<!function )\brunLives\(/)).toEqual([
      "app/beside.ts",
      "app/job-mark.ts",
      "app/poll.ts",
    ]);
    // A command of the program that read a variable itself would have a rule of its own for being inside a job.
    expect(holding(/\b(?:JOB|RUN)_VARIABLE\b/).filter((name) => name.startsWith("cli/"))).toEqual(
      [],
    );
  });

  // What a lost queue asks of a job has one home, `orBeside`: the naming of a command and the poll of a waiting job
  // ask through it, and nothing else decides who runs beside the queue. A job beside it reads the same errors only to
  // ask again until its row is left.
  test("a job goes beside the queue through orBeside alone", () => {
    const calls = (pattern: RegExp) =>
      Object.fromEntries(
        files
          .map(({ name, source }) => [name, source.match(pattern)?.length ?? 0] as const)
          .filter(([, count]) => count > 0),
      );
    expect(calls(/\borBeside(?:<\w+>)?\(/g)).toEqual({
      "app/beside.ts": 1,
      "app/take-turn.ts": 1,
      "app/wait-for-turn.ts": 1,
    });
    expect(calls(/\bplaceBeside\.take\(/g)).toEqual({ "app/beside.ts": 1 });
    expect(
      Object.keys(calls(/instanceof (?:Unsupported|Unusable)\b/g)).filter((name) =>
        name.startsWith("app/"),
      ),
    ).toEqual(["app/beside.ts", "app/leave-queue.ts"]);
    // What says that a file of Menisk cannot be used is made by `unusable` alone: the rest cannot mistake it.
    expect(calls(/\bnew Unusable\(/g)).toEqual({ "adapters/database.ts": 1 });
  });

  test("the lock of the place beside the queue is bound by the two systems and made in one place", () => {
    expect(
      files
        .filter(({ source }) => /\bFLOCK\b|\bflock\(/.test(withoutComments(source)))
        .map(({ name }) => name),
    ).toEqual([
      "adapters/linux/place-beside.ts",
      "adapters/macos/place-beside.ts",
      "adapters/posix/place-beside.ts",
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
      files.filter(({ source }) => /\bcontentOf\b/.test(source)).map(({ name }) => name),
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
      .map(({ name }) => name);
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

  // Who may end the program: `main.ts` after any command, the guard, which ends with the status of its command, and
  // `menisk run`, which does not wait for ever for the reader of its messages once a signal asked it to end.
  test("only main, `menisk run` and its guard import the module that ends the program", () => {
    expect(
      files
        .filter(({ name }) => importsOf(name).some(({ path }) => path === "cli/end-with.ts"))
        .map(({ name }) => name),
    ).toEqual(["cli/guard.ts", "cli/main.ts", "cli/run.ts"]);
  });

  test("only the answer and the messages write on the outputs of the program", () => {
    expect(
      files
        .filter(({ name }) =>
          importsOf(name).some(({ path }) => path === "adapters/whole-write.ts"),
        )
        .map(({ name }) => name),
    ).toEqual(["cli/answer.ts", "cli/messages.ts"]);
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
        .map(({ name }) => name),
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

  // The modes of the terminal have one door, which changes them at once: the one of the runtime first waits until the
  // terminal has read all that was written to it, for ever when it stopped reading, and no signal is heard meanwhile.
  test.each(files)(
    "$name does not change the modes of the terminal by itself",
    ({ name, source }) => {
      expect(source.match(/\bsetRawMode\b|\bstty\b/)?.[0]).toBeUndefined();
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

  // What a job holds is one rule, `heldBy`: a read with no memory (the members of a container, the memory of a
  // command at a terminal) asks it, and a look of a stop asks the `Roster`, which asks it from all the stop found.
  test("every read of what a job holds goes through heldBy, and no tree is walked on the side", () => {
    const asks = (name: string, rule: RegExp) => sourceOf(name).match(rule)?.length;
    for (const name of ["adapters/posix/sessions.ts", "adapters/processes.ts"]) {
      expect([name, asks(name, /\bheldBy\(/g)]).toEqual([name, 1]);
      expect([name, asks(name, /\broster\.look\(/g)]).toEqual([name, 1]);
    }
    expect(files.filter(({ source }) => /\bdescendantsOf\b/.test(source))).toEqual([]);
  });

  // What ends a job is one stop, `climb`: TERM, a look every `LOOK_EVERY` ms, KILL. Only it waits; each kind of
  // job only says how it is looked at and signalled. No other timer may be used to wait in a stop.
  test("every stop goes through the one ladder", () => {
    const TIMER = /\b(?:Bun\.sleep|setTimeout|setInterval|within)\(/;
    // Every file that waits on a timer, by name: a stop cannot be written with one of them anywhere else.
    const timers = files.filter(({ source }) => TIMER.test(source)).map(({ name }) => name);
    expect(timers).toEqual(Object.keys(WAITS).sort());
    // Of those, the one that starts a guard may only wait for its answer, never between two looks.
    expect(
      sourceOf("adapters/posix/start.ts").match(/\b(?:Bun\.sleep|setTimeout|setInterval)\(/)?.[0],
    ).toBeUndefined();
    for (const name of ["adapters/posix/start.ts", "adapters/posix/guard.ts"]) {
      expect(sourceOf(name)).toMatch(/\bclimb\(/);
    }
    expect(sourceOf("adapters/processes.ts").match(/\bclimb\(/g)).toHaveLength(1);
    // A sweep and the stop of a command at a terminal look at it and signal it the same way.
    expect(sourceOf("adapters/processes.ts")).toMatch(/\bclimb\(commandSteps\(/);
    expect(sourceOf("adapters/processes.ts")).toMatch(/\bstepOnce\(\s*commandSteps\(/);
  });

  // What both systems do alike is written once, in adapters/posix/, and only the two systems load it.
  test.each(files)("$name loads adapters/posix/ only as a system or as itself", ({ name }) => {
    const loads = importsOf(name).some(({ path }) => path?.startsWith("adapters/posix/"));
    const allowed = /^adapters\/(macos|linux|posix)\//.test(name);
    expect({ name, loads: loads && !allowed }).toEqual({ name, loads: false });
  });

  // The guard has no access to the queue: it reads one socket and the processes of its session.
  test("the guard never reaches the queue", () => {
    const queue = [...reached("adapters/posix/guard.ts")].filter(
      (name) => name === "adapters/connections.ts" || name.startsWith(QUEUE_ADAPTER),
    );
    expect(queue).toEqual([]);
  });

  // A hook runs before every command of every agent: it only reads the queue, takes no place beside it and follows no
  // command. Each thing it must not do is known by a word that cannot be done without: `writeAct` for a write of the
  // queue (the end of a place included), and the types of the place beside it and of a command that runs.
  test.each([
    ["writes to the queue", /\bwriteAct\b/],
    ["takes the place beside it", /\bPlaceBeside\b/],
    ["follows a command that runs", /\bRunning\b/],
  ])("the hook reaches no code of app/ that %s", (_, word) => {
    const who = holding(word).filter((name) => name.startsWith("app/"));
    expect(who).not.toEqual([]);
    expect(who.filter((name) => reached("cli/hook.ts").has(name))).toEqual([]);
  });

  // What an agent reads is written by the wrapper, through forAgent: the guard tells it the facts over the socket.
  test("the guard writes nothing on a stream", () => {
    const source = sourceOf("adapters/posix/guard.ts");
    expect(source.match(/console\.|process\.std(?:out|err)|writeSync\(/)?.[0]).toBeUndefined();
  });

  // What only looks at the queue reads it with `readRuns`, which reads on a read connection, through `pastRuns`.
  // No other way in is taken: the queue that is written would write (create the file, and wait for a lock another
  // process holds) before every command, and `explain` runs nothing. The connection that does it is the one the
  // process holds, and no file but `connections.ts` opens a database.
  test.each(["cli/hook.ts", "cli/explain.ts"])(
    "%s reads the queue only through pastRuns",
    (entry) => {
      const own = new Set([
        QUEUE_FACADE,
        "adapters/connections.ts",
        "adapters/open-database.ts",
        "cli/queue-file.ts",
      ]);
      const opening = files
        .filter(({ name }) => reached(entry).has(name) && !own.has(name))
        .filter(
          ({ name, source }) =>
            /\b(?:openQueue|queueStore)\b|\bnew (Open)?Database\(/.test(source) ||
            loads(name, "bun:sqlite"),
        )
        .map(({ name }) => name);
      expect(opening).toEqual([]);
      const taken = importsOf("cli/past-runs.ts").filter(
        ({ path }) => path === "cli/queue-file.ts",
      );
      expect(taken.map(({ clause }) => clause)).toEqual(["{ queueReader }"]);
      expect(sourceOf("cli/past-runs.ts")).toMatch(/\breadRuns\(/);
      expect(reached(entry).has("cli/past-runs.ts")).toBe(true);
    },
  );

  test("the queue of the machine is opened by one factory", () => {
    expect(holding(/(?<!function )\bopen(?:Queue|Reading)\(|["'`]queue\.db/)).toEqual([
      "cli/queue-file.ts",
    ]);
  });

  // The queue is a port of the domain, and its adapter a facade over one file for each part.
  const queueImports = () =>
    files.flatMap(({ name }) =>
      importsOf(name).flatMap(({ path = "" }) =>
        path.startsWith(QUEUE_ADAPTER) ? [{ name, path }] : [],
      ),
    );

  test("the queue adapter has one door, and one file goes through it", () => {
    const fromOutside = queueImports().filter(({ name }) => !name.startsWith(QUEUE_ADAPTER));
    expect(fromOutside).toEqual([{ name: "cli/queue-file.ts", path: QUEUE_FACADE }]);
  });

  test("a part of the queue adapter knows the schema, and no other part nor the facade", () => {
    const between = queueImports().filter(
      ({ name, path }) =>
        name.startsWith(QUEUE_ADAPTER) &&
        name !== QUEUE_FACADE &&
        path !== `${QUEUE_ADAPTER}queue-schema.ts`,
    );
    expect(between).toEqual([]);
  });

  test("the port of the queue is types alone", () => {
    const code = withoutComments(sourceOf("domain/stored-queue.ts"));
    expect(code.match(/^export (?!type |interface )[^\n]*/m)?.[0]).toBeUndefined();
  });

  // The guard of a job is this program started again: from the sources, with the flags of their shebang.
  test("the guard of a job is started with the flags of the shebang", () => {
    const [, given = ""] =
      /\[process\.execPath,\s*((?:"[^"]*",\s*)+)script\]/.exec(
        sourceOf("adapters/posix/start.ts"),
      ) ?? [];
    expect([...given.matchAll(/"([^"]*)"/g)].map(([, flag]) => flag)).toEqual(
      flagsOfShebang(sourceOf("cli/main.ts")),
    );
  });

  // `menisk run` joins its container before it starts anything, `git` included: where the job must be
  // joined first (Windows, later), a process started before is outside of it. The crash handler of the program above is
  // inherited in the same way (tests/cli/crash-handler.test.ts holds the behaviour). So no call is written before.
  test("menisk run joins its container, then leaves the crash handler, before any other call", () => {
    const code = withoutComments(sourceOf("app/run-job.ts"));
    const calls = [...code.matchAll(/([\w.]+)(?:<[^<>()]*>)?\(/g)].map(([, name]) => name);
    expect(calls.slice(0, 3)).toEqual(["runJob", "enterContainers", "leaveCrashHandler"]);
  });

  // The machine is kept from idle sleep by one act: `menisk run` asks `System.keepAwake`, once, before it waits
  // for its turn (tests/cli/keep-awake.test.ts holds the behaviour). Only macOS holds it, with `caffeinate` for
  // idle sleep (never `-s`), and no power setting is changed.
  test("idle sleep is held in one place, by one caller, and no power setting is written", () => {
    const naming = (word: RegExp) =>
      files.filter(({ source }) => word.test(source)).map(({ name }) => name);
    expect(naming(/pmset|disablesleep/i)).toEqual([]);
    // The other file only knows `caffeinate` as a word to see through in front of a command (the wrappers table).
    expect(naming(/caffeinate/)).toEqual(["adapters/macos/holder.ts", "domain/wrappers.ts"]);
    expect(naming(/systemd-inhibit/)).toEqual([]);
    expect(naming(/\bkeepAwake\(/)).toEqual([
      "adapters/linux/system.ts", // which does nothing
      "adapters/processes.ts", // the facade of the adapters
      "app/run-job.ts", // the only caller
      "domain/system.ts", // the port
    ]);
  });

  // What is printed has one design: the blocks and the values of src/cli/terminal/ decide the padding, the
  // colour and the unit of everything. Nothing else pads, writes an escape sequence or rounds a number to
  // show it, measures it or cuts it. What an agent reads on stderr or in a hook answer goes through forAgent,
  // and so uses the units of the same home.
  const ESCAPE_BYTE = /\\x1b|\\u001b|\\u\{1b\}|\\e\[|fromCharCode\(\s*27/;
  const OF_THE_TERMINAL = new RegExp(
    `${ESCAPE_BYTE.source}|${/\.pad(?:Start|End)\(|\.toFixed\(|\.toLocale\w*\(|Intl\.|" "\.repeat\(/.source}`,
  );
  test.each(files)("$name draws nothing itself, unless it is the terminal", ({ name, source }) => {
    if (name.startsWith("cli/terminal/")) return;
    expect(source.match(OF_THE_TERMINAL)?.[0]).toBeUndefined();
  });

  test("the escape byte is written in one file", () => {
    expect(files.filter(({ source }) => ESCAPE_BYTE.test(source)).map(({ name }) => name)).toEqual([
      "cli/terminal/escapes.ts",
    ]);
  });

  // The renderers are the only code that knows how a Doc is drawn, and a command never loads them: it builds.
  test("only the terminal chooses a renderer", () => {
    const renderers = ["cli/terminal/person.ts", "cli/terminal/pipe.ts"];
    const users = files
      .filter(({ name }) => importsOf(name).some(({ path }) => renderers.includes(path ?? "")))
      .map(({ name }) => name);
    expect(users).toEqual(["cli/terminal/terminal.ts"]);
  });

  // The folder of the terminal has five doors. Every other module of it is its own, a new one without a word here.
  test("from outside the terminal, only its doors are imported", () => {
    const folder = "cli/terminal/";
    const taken = files
      .filter(({ name }) => !name.startsWith(folder))
      .flatMap(({ name }) => importsOf(name).map(({ path }) => path ?? ""))
      .filter((path) => path.startsWith(folder));
    expect([...new Set(taken)].sort()).toEqual([
      "cli/terminal/agent-line.ts", // the line an agent reads
      "cli/terminal/blocks.ts", // what a command builds
      "cli/terminal/screen.ts", // the live screen
      "cli/terminal/terminal.ts", // what draws
      "cli/terminal/writer.ts", // whether the terminal still takes output
    ]);
  });

  // A secret is hidden before a store sees it, by one rule and one digest. Only the adapters that name content or a
  // command line by a hash and the one file of `cli/` that builds the digest from the key file know `hash.ts`, so no layer above can hash a value its own way.
  test("the digest is built in one place, and no rule of app or domain reaches the hash", () => {
    const importsHash = files
      .filter(({ name }) => importsOf(name).some(({ path }) => path === "adapters/hash.ts"))
      .map(({ name }) => name);
    expect(importsHash).toEqual([
      "adapters/git.ts",
      "adapters/queue/jobs.ts",
      "cli/machine-digest.ts",
    ]);
    const buildsDigest = files
      .filter(({ source }) => /\b(digestAt|readingDigestAt)\(/.test(source))
      .map(({ name }) => name);
    expect(buildsDigest).toEqual(["adapters/hash.ts", "cli/machine-digest.ts"]);
    const machineDigest = files
      .filter(({ source }) => /\bmachineDigest\(/.test(source))
      .map(({ name }) => name);
    expect(machineDigest).toEqual(["cli/run.ts"]);
    // Only `run` makes the key: what looks in the history reads it.
    const reads = files
      .filter(({ source }) => /\bmachineReadingDigest\(/.test(source))
      .map(({ name }) => name);
    expect(reads).toEqual(["cli/explain.ts", "cli/refusal.ts"]);
  });

  // What the store takes and what a task is made of are types: tests/domain/task.rows.ts.
  test("the brands of a task and a shown line are each made in one file", () => {
    const makers = (brand: RegExp) =>
      files.filter(({ source }) => brand.test(source)).map(({ name }) => name);
    expect(makers(/\[(NAMED|SHOWN)\]: true,/)).toEqual(["domain/task.ts"]);
    expect(makers(/\[HIDDEN\]: true,/)).toEqual(["domain/redaction.ts"]);
  });

  // One entry hides a line (`hideLine`, fed by `NormalLine`), and a task and a shown line are made from what it returns:
  // neither decides alone which raw text is a secret.
  test("one place hides a line", () => {
    const hides = files.filter(({ source }) => /\bhideLine\(/.test(source)).map(({ name }) => name);
    expect(hides).toEqual(["app/known-command.ts", "domain/redaction.ts"]);
    // The reader and the names that say a secret are reached through that one entry only.
    const importers = (module: string) =>
      files
        .filter(({ name }) => importsOf(name).some(({ path }) => path === module))
        .map(({ name }) => name);
    expect(importers("domain/secret-reader.ts")).toEqual(["domain/redaction.ts"]);
    expect(importers("domain/secret-name.ts")).toEqual(["domain/secret-reader.ts"]);
  });

  // What an assignment is has one rule per program that reads one: the shell's (`words.ts`) and that of `env`
  // (`wrappers.ts`). What hides a line or tells its kind asks `NormalLine` or that rule, and matches none of its own.
  test("the reader and the kind of a command match no assignment of their own", () => {
    const reads = files
      .filter(({ source }) => /\bASSIGNMENT\b/.test(source))
      .map(({ name }) => name);
    expect(reads).toEqual(["domain/shell-line.ts", "domain/words.ts"]);
  });

  // A private file and the folder that holds it have their modes in one file.
  test("the modes of private files and folders are written once", () => {
    const writes = files
      .filter(({ name }) => !name.startsWith("domain/"))
      .filter(({ source }) => /\b0o[67]00\b/.test(source))
      .map(({ name }) => name);
    expect(writes).toEqual(["adapters/private-file.ts"]);
  });

  // A word that holds a space is a line for a shell, said by `isShellLine` and nowhere else.
  test("a word that holds a space is told by one function", () => {
    const writes = files
      .filter(({ source }) => source.includes("/\\s/.test("))
      .map(({ name }) => name);
    expect(writes).toEqual([]);
  });

  // The wrappers are one table (`wrappers.ts`), read through `NormalLine.of`: no other file lists them, and what reads
  // a normal line never names one.
  test("no file but the wrappers table lists the wrappers", () => {
    const NAMES = ["nice", "timeout", "gtimeout", "nohup", "caffeinate", "stdbuf", "xargs"];
    const listing = files
      .filter(({ name }) => name !== "domain/wrappers.ts")
      .filter(({ source }) => NAMES.filter((word) => source.includes(`"${word}"`)).length >= 2)
      .map(({ name }) => name);
    expect(listing).toEqual([]);
    for (const reader of ["domain/shell-line.ts", "domain/command-line.ts", "domain/pass.ts"]) {
      const source = sourceOf(reader);
      expect(NAMES.filter((word) => source.includes(`"${word}"`))).toEqual([]);
    }
  });

  // Which program a line runs, and how it was reached, is one answer (`runOf`): the worker limit once had a pattern of
  // its own, and gave jest's option to `eslint packages/jest`.
  test("the tables of the runners are read by the reader of the tools, and by the rules for their names", () => {
    const reachTables =
      /\bJS\.(?:ownValued|execVerbs|programRunners|shellWords|readPastProgram|packageScript|runtime)\b/;
    expect(holding(reachTables)).toEqual(["domain/tool-reading.ts", "domain/tools.ts"]);
    expect(holding(/\bJS\.(?:runners|runVerbs)\b/)).toEqual([
      "domain/default-rules.ts",
      "domain/tool-reading.ts",
      "domain/tools.ts",
    ]);
    // A runner or jest is named by the data and the expressions of the rules alone: another file asks.
    expect(holding(/\b(?:npx|bunx|pnpm|corepack)\b|(?<![.\w])jest\b/)).toEqual([
      "domain/default-rules.ts",
      "domain/tools.ts",
    ]);
    expect(holding(/\bJS\.jest\b/)).toEqual([
      "domain/default-rules.ts",
      "domain/tools.ts",
      "domain/workers.ts",
    ]);
    expect(holding(/\brunOf\(/)).toEqual(["domain/tool-reading.ts", "domain/workers.ts"]);
  });

  // What ends a command of a shell line is read by the shell reader, the rules and the reader of the tools.
  test("the signs that end a command are written once", () => {
    const writes = files.filter(({ source }) => source.includes(";&|")).map(({ name }) => name);
    expect(writes).toEqual(["domain/words.ts"]);
  });

  // What the shell computes before a command sees a word has one rule, `isComputed`, and a rule that reads a word asks it.
  test("the character class of a computed word is written once", () => {
    const writes = files.filter(({ source }) => source.includes("[$`]")).map(({ name }) => name);
    expect(writes).toEqual(["domain/words.ts"]);
  });

  // Run, the hook and explain read a line through `NormalLine`, never through its words alone.
  test("what knows a command takes a normal line", () => {
    for (const name of ["app/known-command.ts", "app/queue-view.ts"]) {
      expect(sourceOf(name)).toMatch(/line: NormalLine/);
    }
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

  // Only a connection reads what SQLite says of a failure: the stores and everything above ask what happened in the
  // words of the program (`LockBusy`, `FileGone`, `Unsupported`).
  test("a code of SQLite is read by the connection and its helpers, nowhere above", () => {
    const readers = files
      .filter(({ source }) => /SQLITE_|\bcodeOf\b|\bisBusy\b|\bisDeleted\b/.test(source))
      .map(({ name }) => name);
    expect(readers).toEqual(["adapters/connections.ts", "adapters/database.ts"]);
  });

  // A wait has one home, the table of acts: no file keeps a number of milliseconds of its own for the queue, and no
  // function takes one with a default. The few that take the wait of an attempt are the ones that wait.
  test("a wait for the queue is written in the table of acts only", () => {
    const waiting = files
      .filter(({ source }) => /\bwait\??: number/.test(source))
      .map(({ name }) => name);
    expect(waiting).toEqual(["adapters/connections.ts", "adapters/within.ts", "domain/acts.ts"]);
    expect(
      files
        .filter(({ source }) => /\bwait\s*=\s*\d|\bwait\?:/.test(source))
        .map(({ name }) => name),
    ).toEqual([]);
    expect(
      files.filter(({ source }) => /export const \w*WAIT\b/.test(source)).map(({ name }) => name),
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
        .map(({ name }) => name);
    expect(makers(/\bnew Acts\b/, files)).toEqual(["cli/process-acts.ts"]);
    expect(makers(/\bnew Connections\(/, files)).toEqual(["cli/process-acts.ts"]);
    expect(makers(/\bnew Acts\b/, testFiles)).toEqual(["support.ts"]);
    expect(makers(/\bnew Connections\(/, testFiles)).toEqual(["support.ts"]);
  });

  test.each([
    `select value from ${CONTAINERS}`,
    `SELECT value FROM ${CONTAINERS}`,
    `select value\nfrom\n  ${CONTAINERS}`,
    `select value from "${CONTAINERS}"`,
    `select 1 from job join ${CONTAINERS} on job.id = job_id`,
    `select 1 from job, main.${CONTAINERS}`,
  ])("a query of the containers is seen in %j", (query) => {
    expect(query).toMatch(ASKS_CONTAINERS);
  });

  test("the rows of the containers of a queue file are read in one place for the tests", () => {
    const readers = testFiles
      .filter(({ source }) => ASKS_CONTAINERS.test(withoutComments(source)))
      .map(({ name }) => name);
    expect(readers).toEqual(["support.ts"]);
  });

  test("the command of a job is started in one place", () => {
    const starts = files
      .filter(({ source }) => /\bBun\.spawn(?:Sync)?\(/.test(source))
      .map(({ name }) => name);
    // Every other start is of a program that Menisk chose itself: the installer, the holder, the guard, and through
    // `askProgram` those it asks a question.
    expect(starts).toEqual([
      "adapters/ask-program.ts",
      "adapters/installer.ts",
      "adapters/macos/holder.ts",
      "adapters/posix/start.ts",
      "adapters/start-program.ts",
    ]);
  });

  // A question to a program is bounded and its program killed by one function: these ask one.
  test("a program is asked a question through askProgram, and top by its adapter alone", () => {
    expect(holding(/(?<!function )\baskProgram\(/)).toEqual([
      "adapters/agents/claude.ts",
      "adapters/git.ts",
      "adapters/macos/top.ts",
    ]);
    expect(holding(/\/usr\/bin\/top\b/)).toEqual(["adapters/macos/top.ts"]);
  });

  // What frees a process of macOS short of a restart is not proved safe: the guide gives it beside its cost, to a
  // person who chose to read, and an agent that reads an output would take it for an order.
  test("no output of the program names the command that restarts a process of macOS", () => {
    expect(holding(/\bkillall\b/)).toEqual([]);
    expect(holding(/\bkillall\b/, site.files)).toEqual([]);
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
      ...queueFiles.map(({ name }) => name),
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

  // Menisk has no runtime dependency: what a tool of the site's build needs is never the program's.
  test("the program imports only itself, Bun and Node", () => {
    const strays = files.flatMap(({ name }) =>
      importsOf(name)
        .filter(({ specifier }) => !/^(?:\.|node:|bun(?::|$))/.test(specifier))
        .map(({ specifier }) => `${name}: ${specifier}`),
    );
    expect(strays).toEqual([]);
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

  test("is written in numbers nowhere: DAY of domain/units.ts is made of its hour", () => {
    expect(
      files.filter(({ source }) => writesADay(withoutComments(source))).map(({ name }) => name),
    ).toEqual([]);
  });
});

describe("the units of time and of memory", () => {
  const DECLARED =
    /\b(?:const|let)\s+(?:SECOND|MINUTE|HOUR|DAY|(?:BYTES|MS|SECONDS|MINUTES|HOURS|MILLISECONDS|NANOSECONDS)_PER_[A-Z]+)\b|\b1024\s*\*\*\s*3\b/;

  test("a second declaration is seen", () => {
    for (const code of [
      "const MINUTE = 60_000;",
      "const BYTES_PER_GB = 2 ** 30;",
      "const MS_PER_SECOND = 1000;",
      "const bytes = 1024 ** 3;",
    ]) {
      expect([code, DECLARED.test(code)]).toEqual([code, true]);
    }
    for (const code of ["const BEAM_STEPS_A_SECOND = 60;", "const SESSION_FILE_MAX = 64 * 1024;"]) {
      expect([code, DECLARED.test(code)]).toEqual([code, false]);
    }
  });

  test("are declared in domain/units.ts only, but for the site kit, which imports nothing", () => {
    const ROOT = join(SRC, "..");
    const declaring = ["src", "tests", "scripts", "site"].flatMap((folder) =>
      readSourceTree(join(ROOT, folder), folder, (name) => name.endsWith(".ts"))
        .files.filter(({ source }) => DECLARED.test(withoutComments(source)))
        .map(({ name }) => `${folder}/${name}`),
    );
    // This file writes the samples above.
    expect(declaring.filter((name) => name !== `tests/${THIS_FILE}`)).toEqual([
      "src/domain/units.ts",
      "site/kit/motion.ts",
    ]);
  });
});

// A signal of a stop is made from the look made just before it: only the one act of the ladder calls a step's signals.
test("only the ladder of a stop asks or forces what a look found", () => {
  const signals = files.filter(({ source }) => /\bsteps\.(?:ask|force)\(/.test(source));
  expect(signals.map(({ name }) => name)).toEqual([STOP_LADDER]);
});

// One queue and one budget. The store alone still names a lane: the column an older menisk reads and writes, whose
// schema says why (`queue-schema.ts`). Its other files name that column in their statements, and its one value.
const STORE_SCHEMA = "adapters/queue/queue-schema.ts";
const STORE_COLUMN =
  /(?:\blane: )?\bLANE_IN_STORE\b|\$lane\b|\blane(?= = \?)|(?<=\((?:\w+, )*)lane(?=[,)])/g;
test("no word lane is written in src or site, but for the column of the store", () => {
  const naming = [...files, ...site.files.map((file) => ({ ...file, name: `site/${file.name}` }))]
    .filter(({ name }) => name !== STORE_SCHEMA)
    .flatMap(({ name, source }) => {
      const code = withoutComments(source);
      const left = name.startsWith("adapters/queue/") ? code.replace(STORE_COLUMN, "") : code;
      return left
        .split("\n")
        .filter((line) => /lane/i.test(line))
        .map((line) => [name, line.trim()]);
    });
  expect(naming).toEqual([]);
});

// A mode applies to the next starts: what runs is never stopped or booked anew for it.
describe("the mode of a queue", () => {
  test("is unknown to what stops a process", () => {
    const stops = files.filter(
      ({ name, source }) =>
        /\.kill\(|\bsteps\.(?:ask|force)\(/.test(source) || takes(name, STOP_LADDER),
    );
    // The ladder is still where it is looked for.
    expect(stops.filter(({ name }) => takes(name, STOP_LADDER))).not.toEqual([]);
    const knowing = stops.filter(
      ({ name, source }) =>
        importsOf(name).some(({ path }) => path?.endsWith("/mode.ts")) ||
        /\b(?:chosenMode|budgetOf|machineOf|capacityOf)\b/.test(withoutComments(source)),
    );
    expect(knowing.map(({ name }) => name)).toEqual([]);
  });

  test("is read with a look of the queue, and to be told", () => {
    expect(holding(/\.chosenMode\(/).sort()).toEqual(["app/mode.ts", "app/queue-look.ts"]);
  });

  test("makes a machine only where it is judged or shown", () => {
    expect(holding(/(?<!function )\bmachineOf\(/).sort()).toEqual([
      "app/look-then-act.ts",
      "app/queue-status.ts",
    ]);
  });
});

describe("a trap set by a script of a test", () => {
  test("is read wherever it is, save in the `setUp` of a ready script", () => {
    for (const refused of [
      `start("trap '' TERM; sleep 30 & wait");`,
      `readyScript({ setUp: "", say: "echo ready", goesOn: "trap '' TERM; wait" });`,
      `readyScript({ setUp: "sleep 1", goesOn: "trap 'exit 7' TERM" });`,
      `const IGNORES_TERM = "trap '' TERM";`,
      `\`\${first} trap - TERM\``,
      `start("echo ready; trap : INT; wait");`,
      `start("echo ready; trap cleanup TERM; wait");`,
      `start("echo ready; trap  '' TERM");`,
      `start('echo ready; trap "" TERM');`,
      `start(\`echo ready; trap \${body} TERM\`);`,
      `start("echo ready; trap $body TERM");`,
    ]) {
      expect([refused, strayTraps(refused)]).toEqual([refused, [refused]]);
    }
    for (const allowed of [
      `readyScript({ setUp: "trap '' TERM; sleep 30 &", say: "echo ready", goesOn: "wait" });`,
      `  setUp: \`trap 'exit \${CODE}' TERM; trap '' HUP\`,`,
      `readyScript({\n  setUp:\n    "trap '' TERM; sleep 60 &",\n});`,
      `// trap '' TERM`,
      `/* trap '' TERM */`,
    ]) {
      expect([allowed, strayTraps(allowed)]).toEqual([allowed, []]);
    }
  });

  test("is set in the `setUp` of a ready script, in every file of the tests", () => {
    const stray = testFiles
      .filter(({ name }) => name !== THIS_FILE)
      .flatMap(({ name, source }) => strayTraps(source).map((line) => `${name}: ${line.trim()}`));
    expect(stray).toEqual([]);
  });
});
