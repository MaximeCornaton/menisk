import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { filesBelow } from "./tree.ts";

const SRC = join(import.meta.dir, "..", "src");
const files = filesBelow(SRC)
  .filter((name) => name.endsWith(".ts"))
  .map((name) => ({ name, source: readFileSync(join(SRC, name), "utf8") }));

const TESTS = join(import.meta.dir);
const testFiles = filesBelow(TESTS)
  .filter((name) => name.endsWith(".ts"))
  .map((name) => ({ name, source: readFileSync(join(TESTS, name), "utf8") }));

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
        const imported = posix.normalize(posix.join(posix.dirname(name), target)).split("/")[0];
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
      const own = name.match(/^adapters\/(macos|linux|windows)\//)?.[1];
      const choosers = ["adapters/system.ts", "adapters/awake.ts"];
      const allowed = choosers.includes(name) ? ["macos", "linux", "windows"] : own ? [own] : [];
      const reached = [...source.matchAll(/\b(?:from |import\()"[^"]*\/(macos|linux|windows)\//g)];
      expect(
        reached.map((one) => one[1]).filter((system) => !allowed.includes(system ?? "")),
      ).toEqual([]);
    },
  );

  // One place reads which system this is, so the two choosers (`system`, `awake`) cannot disagree; the tests
  // read it in one place too (tests/platform.ts).
  test.each(files)(
    "$name reads process.platform only in adapters/platform.ts",
    ({ name, source }) => {
      if (name === "adapters/platform.ts") return;
      expect(source.match(READS_PLATFORM)?.[0]).toBeUndefined();
    },
  );

  // The factory is the choice: `systemName` is read by the two choosers only (and defined in platform.ts), so no
  // third place picks an adapter by system, whether by import, by table or by a branch on the name.
  test.each(files)(
    "$name does not choose an adapter by system, only adapters/system.ts and adapters/awake.ts do",
    ({ name, source }) => {
      if (["adapters/platform.ts", "adapters/system.ts", "adapters/awake.ts"].includes(name))
        return;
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
    for (const own of ["adapters/linux/awake.ts", "adapters/windows/awake.ts"]) {
      expect((PATHS.get(own) ?? "").match(/^\S[^\n]*\bdlopen\(/m)?.[0]).toBeUndefined();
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
      source.match(/\bBun\s*\[|\bBun\.\$|\bnew Function\b|\beval\(|\brequire\(/)?.[0],
    ).toBeUndefined();
    // A path that is not written in the code is a file the guard cannot follow.
    expect(source.match(/\bimport\(\s*(?!")/)?.[0]).toBeUndefined();
  });

  const PATHS = new Map(files.map(({ name, source }) => [name, source]));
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
        todo.push(posix.normalize(posix.join(posix.dirname(name), target)));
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
    // The memory of a command and the look of its stop.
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

  // Whether a system has containers is asked of one reader, `JobContainers`: no other code tests for their absence.
  test("System.containers is read only by adapters/containers.ts", () => {
    expect(
      files.filter(({ source }) => /\bsystem\.containers\b/.test(source)).map(({ name }) => name),
    ).toEqual(["adapters/containers.ts"]);
  });

  // The docs name what the code has: each method of the port, and each system that has a folder.
  const ARCHITECTURE = readFileSync(join(import.meta.dir, "..", "docs", "architecture.md"), "utf8");
  const portSource = files.find(({ name }) => name === "domain/system.ts")?.source ?? "";
  /** `look`, `end`, `hardware`, `pressure`, `containers` and `keepAwake`: a port that has fewer was read wrong. */
  const MIN_PORT_METHODS = 6;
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

  // A command is started below the screen by one act, which gives the rule the act that spawns
  // (`startBelowScreen`): the priority of this process is read and set in one place, and the rule is applied in one.
  // The byte order of what a system writes is said once, for every adapter that reads such bytes.
  test("a command is started below the screen in one place, and the byte order is said in one", () => {
    expect(naming(/\blowerSelfThenSpawn\b/)).toEqual([
      "adapters/priority.ts",
      "adapters/processes.ts",
    ]);
    expect(naming(/\b(?:set|get)Priority\b/)).toEqual(["adapters/priority.ts"]);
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
    const users = files
      .filter(({ source }) => /\/(?:person|pipe)(?:\.ts)?["']/.test(source))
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
