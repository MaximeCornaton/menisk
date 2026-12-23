import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";

const SRC = join(import.meta.dir, "..", "src");
const files = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((name) => name.endsWith(".ts"))
  .map((name) => ({ name, source: readFileSync(join(SRC, name), "utf8") }));

/** What each layer may import, besides itself. The domain holds the rules and touches nothing. */
const ALLOWED: Record<string, { layers: string[]; runtime: boolean }> = {
  domain: { layers: [], runtime: false },
  adapters: { layers: ["domain"], runtime: true },
  app: { layers: ["domain", "adapters"], runtime: false },
  cli: { layers: ["domain", "adapters", "app"], runtime: true },
};

describe("architecture", () => {
  test.each(files)("$name imports only the layers below it", ({ name, source }) => {
    const layer = name.split("/")[0] ?? "";
    const allowed = ALLOWED[layer];
    if (!allowed) throw new Error(`${layer} is not a layer`);
    for (const [, target = ""] of source.matchAll(/\b(?:from |import\()"([^"]+)"/g)) {
      if (target.endsWith("/package.json")) {
        // The version has one home, read by the one file that tells it.
        expect(name).toBe("cli/version.ts");
      } else if (target.startsWith(".")) {
        const imported = normalize(join(dirname(name), target)).split("/")[0];
        expect([layer, ...allowed.layers]).toContain(imported ?? "");
      } else {
        expect({ target, allowed: allowed.runtime }).toEqual({ target, allowed: true });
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
  test.each(files)(
    "$name reaches into a system only through adapters/system.ts",
    ({ name, source }) => {
      const own = name.match(/^adapters\/(macos|linux)\//)?.[1];
      const choosers = ["adapters/system.ts", "adapters/awake.ts"];
      const allowed = choosers.includes(name) ? ["macos", "linux"] : own ? [own] : [];
      const reached = [...source.matchAll(/\b(?:from |import\()"[^"]*\/(macos|linux)\//g)];
      expect(
        reached.map((one) => one[1]).filter((system) => !allowed.includes(system ?? "")),
      ).toEqual([]);
    },
  );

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
    const source = PATHS.get("adapters/clock.ts") ?? "";
    expect(source).not.toMatch(/dlopen|node:fs|Bun\.file|spawn/);
    expect(source.match(/^(?:export )?const \w+ = .*\.now\(/m)?.[0]).toBeUndefined();
    const linux = PATHS.get("adapters/linux/awake.ts") ?? "";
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
      source.match(/\bBun\s*\[|\bBun\.\$|\bnew Function\b|\beval\(|\brequire\(/)?.[0],
    ).toBeUndefined();
    // A path that is not written in the code is a file the guard cannot follow.
    expect(source.match(/\bimport\(\s*(?!")/)?.[0]).toBeUndefined();
  });

  const PATHS = new Map(files.map(({ name, source }) => [name, source]));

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
      for (const [, target = ""] of (PATHS.get(name) ?? "").matchAll(
        /\b(?:from |import\()"(\.[^"]+)"/g,
      )) {
        todo.push(normalize(join(dirname(name), target)));
      }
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
      .filter(({ source }) => /\/release\.ts"/.test(source))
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

  // The program ends in two places: `main.ts` after any command, and the guard, which ends with the status of its
  // command. A screen never exits the process: its ending is a fact that `main.ts` acts on.
  test.each(files)(
    "$name does not exit the process, unless it is an end of the program",
    ({ name, source }) => {
      if (name === "cli/main.ts" || name === "cli/guard.ts") return;
      expect(source.match(/\bprocess\.exit\(/)?.[0]).toBeUndefined();
    },
  );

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
    const text = (name: string) => PATHS.get(name) ?? "";
    expect(text("adapters/posix/sessions.ts")).toMatch(/heldBy\(/);
    expect(text("adapters/processes.ts").match(/\bheldBy\(/g)).toHaveLength(2);
    expect(files.filter(({ source }) => /\bdescendantsOf\b/.test(source))).toEqual([]);
  });

  // What ends a job is one stop, `climb`: TERM, a look every `LOOK_EVERY` ms, KILL. Only it waits; each kind of
  // job only says how it is looked at and signalled. No other timer may be used to wait in a stop.
  test("every stop goes through the one ladder", () => {
    const text = (name: string) => PATHS.get(name) ?? "";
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
  test.each(files)(
    "$name loads adapters/posix/ only as a system or as itself",
    ({ name, source }) => {
      const loads = [...source.matchAll(/\b(?:from |import\()"[^"]*\/?posix\//g)].length > 0;
      const allowed = /^adapters\/(macos|linux|posix)\//.test(name);
      expect({ name, loads: loads && !allowed }).toEqual({ name, loads: false });
    },
  );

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
        .filter(({ source }) => /\bQueueStore\b|\bopenDatabase\b|bun:sqlite/.test(source))
        .map(({ name }) => name);
      expect(opening).toEqual([]);
      const reader = files.find(({ name }) => name === "cli/past-runs.ts")?.source ?? "";
      const imported = reader.match(/import \{([^}]*)\} from "..\/adapters\/queue-store.ts"/)?.[1];
      expect(imported?.trim()).toBe("readRuns");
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
  const OF_THE_TERMINAL =
    /\.pad(?:Start|End)\(|\\x1b|\\u001b|\\u\{1b\}|\\e\[|fromCharCode\(\s*27|\.toFixed\(|\.toLocale\w*\(|Intl\.|" "\.repeat\(/;
  test.each(files)("$name draws nothing itself, unless it is the terminal", ({ name, source }) => {
    if (name.startsWith("cli/terminal/")) return;
    expect(source.match(OF_THE_TERMINAL)?.[0]).toBeUndefined();
  });

  // The renderers are the only code that knows how a Doc is drawn, and a command never loads them: it builds.
  test("only the terminal chooses a renderer", () => {
    const users = files
      .filter(({ source }) => /\/(?:person|pipe)(?:\.ts)?["']/.test(source))
      .map(({ name }) => name)
      .sort();
    expect(users).toEqual(["cli/terminal/terminal.ts"]);
  });

  // A secret is hidden before a store sees it, by one rule and one digest. Only the adapters that make the digest and
  // the one file of `cli/` that builds it from the key file know `hash.ts`, so no layer above can hash a value its own way.
  test("the digest is built in one place, and no rule of app or domain reaches the hash", () => {
    const importsHash = files
      .filter(({ source }) => /from "[^"]*\/hash\.ts"/.test(source))
      .map(({ name }) => name)
      .sort();
    expect(importsHash).toEqual(["adapters/git.ts", "cli/machine-digest.ts"]);
    const buildsDigest = files
      .filter(({ source }) => /\bdigestAt\(/.test(source))
      .map(({ name }) => name)
      .sort();
    expect(buildsDigest).toEqual(["adapters/hash.ts", "cli/machine-digest.ts"]);
    const machineDigest = files
      .filter(({ source }) => /\bmachineDigest\(/.test(source))
      .map(({ name }) => name)
      .sort();
    expect(machineDigest).toEqual(["cli/explain.ts", "cli/refusal.ts", "cli/run.ts"]);
  });

  // The store takes a `Task` and a `ShownLine`, which only `taskOf` and `displayOf` make: a plain text never reaches a row.
  test("the store takes only the branded task and shown line", () => {
    const store = files.find(({ name }) => name === "adapters/queue-store.ts")?.source ?? "";
    const block = (name: string) =>
      store.match(new RegExp(`interface ${name}\\b[^{]*\\{[^}]*\\}`))?.[0] ?? "";
    expect(block("NewJob")).toMatch(/\btask: Task;/);
    expect(block("NewJob")).toMatch(/\bline: ShownLine;/);
    expect(block("Remembered")).toMatch(/\btask: Task;/);
    expect(store).toMatch(/saveRun\(\{ text: task \}: Task,/);
    expect(store).toMatch(/\badd\(\{ task, line, priority, \.\.\.job \}: NewJob\)/);
    // The brands are made in one file, by the two functions that hide.
    const brands = files
      .filter(({ source }) => /\[(NAMED|SHOWN)\]: true,/.test(source))
      .map(({ name }) => name);
    expect(brands).toEqual(["domain/task.ts"]);
  });

  // One entry hides a line (`hideLine`, fed by `NormalLine`), and a task and a shown line are made from what it returns:
  // neither decides alone which raw text is a secret.
  test("a task and a shown line are made of a hidden line, which one place makes", () => {
    const task = files.find(({ name }) => name === "domain/task.ts")?.source ?? "";
    expect(task).toMatch(/export function taskOf\(\{[^)]*\}: HiddenLine,/);
    expect(task).toMatch(/export function displayOf\(\{[^)]*\}: HiddenLine\)/);
    const hides = files.filter(({ source }) => /\bhideLine\(/.test(source)).map(({ name }) => name);
    expect(hides).toEqual(["app/known-command.ts", "domain/redaction.ts"]);
    const marks = files
      .filter(({ source }) => /\[HIDDEN\]: true,/.test(source))
      .map(({ name }) => name);
    expect(marks).toEqual(["domain/redaction.ts"]);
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
      const source = files.find(({ name }) => name === reader)?.source ?? "";
      expect(NAMES.filter((word) => source.includes(`"${word}"`))).toEqual([]);
    }
  });

  // What the shell computes before a command sees a word has one rule, `isComputed`, and a rule that reads a word asks it.
  test("the character class of a computed word is written once", () => {
    const writes = files.filter(({ source }) => source.includes("[$`]")).map(({ name }) => name);
    expect(writes).toEqual(["domain/words.ts"]);
  });

  // Run, the hook and explain read a line through `NormalLine`, never through its words alone.
  test("what knows a command takes a normal line", () => {
    for (const name of ["app/known-command.ts", "app/explain-command.ts"]) {
      const source = files.find((file) => file.name === name)?.source ?? "";
      expect(source).toMatch(/line: NormalLine/);
    }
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
