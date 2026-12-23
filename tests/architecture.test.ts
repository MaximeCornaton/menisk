import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";

const SRC = join(import.meta.dir, "..", "src");
const files = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((name) => name.endsWith(".ts"))
  .map((name) => ({ name, source: readFileSync(join(SRC, name), "utf8") }));

const SOURCES = new Map(files.map(({ name, source }) => [name, source]));

/** The text of a file of `src`. A name that is not one is a mistake of the test, never an empty file. */
function sourceOf(name: string): string {
  const source = SOURCES.get(name);
  if (source === undefined) throw new Error(`${name} is not a file of src`);
  return source;
}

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
  /("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g;

/**
 * A source without its comments: a commented-out import, an honest case, neither counts nor hides one. A string is
 * kept whole, so `"dir/*"` and `"https://x"` open no comment. Forms it still does not read, as honest limits: a regex
 * literal that holds a quote or `//`, and a backtick inside the `${}` of a template.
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

/** The imports of every file of `src`, read once when the file loads. */
const IMPORTS = new Map(files.map(({ name, source }) => [name, importsIn(name, source)]));

/** Every import of a file of `src`. */
function importsOf(name: string): Import[] {
  const imports = IMPORTS.get(name);
  if (imports === undefined) throw new Error(`${name} is not a file of src`);
  return imports;
}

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

  // Two places choose the system: the rest asks `system`, or reads the awake clock through `clock`, and cannot tell
  // macOS from Linux. The awake clock has a chooser of its own: `system` is loaded by the code that waits on it.
  test.each(files)("$name reaches into a system only through adapters/system.ts", ({ name }) => {
    const own = name.match(/^adapters\/(macos|linux)\//)?.[1];
    const choosers = ["adapters/system.ts", "adapters/awake.ts"];
    const allowed = choosers.includes(name) ? ["macos", "linux"] : own ? [own] : [];
    const reached = importsOf(name).map(
      ({ path }) => path?.match(/^adapters\/(macos|linux)\//)?.[1],
    );
    expect(reached.filter((system) => system !== undefined && !allowed.includes(system))).toEqual(
      [],
    );
  });

  // One place reads which system this is, so the two choosers (`system`, `awake`) cannot disagree.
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
    "app/while-busy.ts": { why: "the pause of a job that waits for the machine", raw: true },
    "cli/terminal/loop.ts": {
      why: "the pace of the live screen: when it reads again, no process is stopped",
      raw: true,
    },
    "cli/terminal/writer.ts": {
      why: "the bound of one write to a terminal that may have stopped taking output",
      raw: false,
    },
  };
  // `busy_timeout` of SQLite is the one wait that is not ours: its own retries, summed, whatever the clock.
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
    ).toEqual(["adapters/database.ts"]);
  });

  // A hook loads the clock for the limits it shares and never reads it: the read of the awake clock is made by the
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
      files
        .filter(({ source }) => /^\S[^\n]*\bdlopen\(/m.test(source))
        .map(({ name }) => name)
        .sort(),
    ).toEqual([
      "adapters/macos/libproc.ts",
      "adapters/macos/libsystem.ts",
      "adapters/macos/session.ts",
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
    expect((source.match(/\bimport\(/g) ?? []).length).toBe(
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

  /** Every file a file imports, however deep, by static and dynamic imports alike. */
  function reached(start: string): Set<string> {
    const seen = new Set<string>();
    const todo = [start];
    for (let name = todo.pop(); name !== undefined; name = todo.pop()) {
      if (seen.has(name)) continue;
      seen.add(name);
      for (const { path } of importsOf(name)) if (path !== undefined) todo.push(path);
    }
    return seen;
  }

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

  // That the terminal stopped taking output is a fact of the writer: the screen reads it to leave the modes alone,
  // and the exit of the program to leave at once. Nothing else keeps a copy of it or decides by it.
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
    const text = sourceOf;
    expect(text("adapters/posix/sessions.ts")).toMatch(/heldBy\(/);
    expect(text("adapters/processes.ts").match(/\bheldBy\(/g)).toHaveLength(2);
    expect(files.filter(({ source }) => /\bdescendantsOf\b/.test(source))).toEqual([]);
  });

  // What ends a job is one stop, `climb`: TERM, a look every `LOOK_EVERY` ms, KILL. Only it waits; each kind of
  // job only says how it is looked at and signalled. No other timer may be used to wait in a stop.
  test("every stop goes through the one ladder", () => {
    const text = sourceOf;
    const TIMER = /\b(?:Bun\.sleep|setTimeout|setInterval|within)\(/;
    // Every file that waits on a timer, by name: a stop cannot be written with one of them anywhere else.
    const timers = files.filter(({ source }) => TIMER.test(source)).map(({ name }) => name);
    expect(timers.sort()).toEqual(Object.keys(WAITS).sort());
    // Of those, the one that starts a guard may only wait for its answer, never between two looks.
    expect(
      text("adapters/posix/start.ts").match(/\b(?:Bun\.sleep|setTimeout|setInterval)\(/)?.[0],
    ).toBeUndefined();
    for (const name of ["adapters/posix/start.ts", "adapters/posix/guard.ts"]) {
      expect(text(name)).toMatch(/\bclimb\(/);
    }
    expect(text("adapters/processes.ts").match(/\bclimb\(/g)).toHaveLength(1);
    // The sweep's stop and the one of a command at a terminal are the same function.
    const sweep = text("adapters/processes.ts").match(
      /export async function stopTree[\s\S]*?\n}\n/,
    )?.[0];
    expect(sweep).toMatch(/\bstopHeld\(/);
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
      ["adapters/queue-store.ts", "adapters/database.ts"].filter((name) =>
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
    const source = files.find(({ name }) => name === "adapters/posix/guard.ts")?.source ?? "";
    expect(source.match(/console\.|process\.std(?:out|err)|writeSync\(/)?.[0]).toBeUndefined();
  });

  // What only looks at the queue reads it with `readRuns`, which opens it to read only, through `pastRuns`.
  // No other way in is taken: a `QueueStore` would write (create the file, and wait for a lock another
  // process holds) before every command, and `explain` runs nothing.
  test.each(["cli/hook.ts", "cli/explain.ts"])(
    "%s reads the queue only through pastRuns",
    (entry) => {
      const own = new Set(["adapters/queue-store.ts", "adapters/database.ts", "cli/past-runs.ts"]);
      const opening = files
        .filter(({ name }) => reached(entry).has(name) && !own.has(name))
        .filter(
          ({ name, source }) =>
            /\bQueueStore\b|\bopenDatabase\b/.test(source) ||
            importsOf(name).some(({ specifier }) => specifier === "bun:sqlite"),
        )
        .map(({ name }) => name);
      expect(opening).toEqual([]);
      const taken = importsOf("cli/past-runs.ts").filter(
        ({ path }) => path === "adapters/queue-store.ts",
      );
      expect(taken.map(({ clause }) => clause)).toEqual(["{ readRuns }"]);
      expect(reached(entry).has("cli/past-runs.ts")).toBe(true);
    },
  );

  // `menisk run` joins its container before it starts anything, `git` included: where the job must be
  // joined first (Windows, later), a process started before is outside of it.
  test("menisk run enters its container before it starts a process", () => {
    const source = files.find(({ name }) => name === "app/run-job.ts")?.source ?? "";
    const entered = source.indexOf("enterContainers()");
    expect(entered).toBeGreaterThan(0);
    for (const spawning of ["knownCommand(", "readContent(", "contentOf(", "Bun.spawn"]) {
      const first = source.indexOf(spawning);
      if (first >= 0) expect(first).toBeGreaterThan(entered);
    }
  });

  // The machine is kept from idle sleep by one act: `menisk run` asks `System.keepAwake`, once, before it waits
  // for its turn (tests/cli/keep-awake.test.ts holds the behaviour). Only macOS holds it, with `caffeinate` for
  // idle sleep (never `-s`), and no power setting is changed.
  test("idle sleep is held in one place, by one caller, and no power setting is written", () => {
    const naming = (word: RegExp) =>
      files
        .filter(({ source }) => word.test(source))
        .map(({ name }) => name)
        .sort();
    expect(naming(/pmset|disablesleep/i)).toEqual([]);
    expect(naming(/caffeinate/)).toEqual(["adapters/macos/holder.ts"]);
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
