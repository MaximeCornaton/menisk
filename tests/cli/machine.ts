import { Database } from "bun:sqlite";
import {
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, sep } from "node:path";
import { AGENTS } from "../../src/adapters/agents/index.ts";
import { clock } from "../../src/adapters/clock.ts";
import { readLimits } from "../../src/adapters/machine.ts";
import { identityOf, membersOf, rootOf } from "../../src/adapters/processes.ts";
import { openQueue } from "../../src/adapters/queue/queue-store.ts";
import { system } from "../../src/adapters/system.ts";
import type { Container } from "../../src/domain/container.ts";
import { PATIENCE } from "../../src/domain/end-of-place.ts";
import { parseJson } from "../../src/domain/json.ts";
import { present } from "../../src/domain/present.ts";
import { type ProcessIdentity, Roster } from "../../src/domain/processes.ts";
import { JOB_VARIABLE, RUN_VARIABLE } from "../../src/domain/queue.ts";
import type { System } from "../../src/domain/system.ts";
import { limitedEnvironment } from "../../src/domain/workers.ts";
import { createRepository } from "../repository.ts";
import {
  endOf,
  forceOnce,
  GONE_COMMAND,
  GONE_RUN,
  inAct,
  jsonAt,
  jsonObjects,
  leftJob,
  readingAgo,
  simulatedProcess,
  stopTree,
} from "../support.ts";
import { until, within } from "../until.ts";
import { writtenLines } from "../written.ts";
import { CLOCK_RUNS_ONCE } from "./held-clock-mark.ts";
import { TOLD, type Told } from "./told-mark.ts";

export const MAIN = join(import.meta.dir, "..", "..", "src", "cli", "main.ts");
/** The flags of the shebang of Menisk (`#!/usr/bin/env -S bun <flags>`): nothing is read of the folder it starts in. */
const FLAGS = present(
  /^#!\S+ -S bun (.+)/.exec(readFileSync(MAIN, "utf8"))?.[1]?.split(" "),
  "flags of the shebang of Menisk",
);
/** A source started by the runtime itself, with no shell and those flags, once the files of `preloads` are loaded. */
export const runtimeOn = (program: string, ...preloads: string[]) => [
  process.execPath,
  ...FLAGS,
  ...preloads.flatMap((file) => ["--preload", file]),
  program,
];
/** Menisk from the sources, as `runtimeOn`. */
export const fromSources = (...preloads: string[]) => runtimeOn(MAIN, ...preloads);
/**
 * The wait of a script for a file that its test, or another script, makes. `written`: for one that must hold something,
 * as a file a shell has opened and not yet written to does not.
 */
export const untilThere = (file: string, { written = false } = {}) =>
  `until [ ${written ? "-s" : "-e"} "${file}" ]; do sleep 0.05; done`;
/** What a pipe holds at most, on macOS and on Linux: a longer text has to wait for its reader. */
export const PIPE_HOLDS = 65_536;
/** The end of a command that stays until its test says, by `TestMachine.endJob`. */
export const UNTIL_ENDED = untilThere("$LOG.end");
/** Looks to be told from now for one to have been taken whole from now: the first may have read the memory before. */
const LOOKS_FOR_A_WHOLE_ONE = 2;
const HELD_CLOCK = join(import.meta.dir, "held-clock.ts");
const TELLS = join(import.meta.dir, "told.ts");
/** Minutes, short: a program looks at its clock again each time a limit of this length is over. */
export const HELD_LIMIT_MINUTES = 0.01;
/** A session of its own, led by a process that sleeps, with one `sleep` in it: its first line of output is the leader's pid. */
const SESSION_OF_ONE_SLEEP = `
import os, subprocess, sys, time
leader = os.fork()
if leader == 0:
    null = os.open(os.devnull, os.O_RDWR)
    for stream in (0, 1, 2):
        os.dup2(null, stream)
    os.setsid()
    subprocess.Popen(["sleep", "99"])
    time.sleep(99)
else:
    print(leader)
    sys.stdout.flush()
    os._exit(0)
`;

const NAMES_NOBODY = join(import.meta.dir, "names-nobody-mark.ts");
const TERMINAL = join(import.meta.dir, "terminal.py");
const SCREEN = join(import.meta.dir, "screen.py");
const PYTHON_FOUND = Bun.which("python3");
/** A terminal for a test is made by python3, by its own path: a test gives its program the path it wants. */
const PYTHON = PYTHON_FOUND ?? "python3";
/** Runs the program that follows it at a terminal of its own (see `terminal.py`). */
export const TERMINAL_TOOL: readonly string[] = [PYTHON, TERMINAL];
/** The settings of the terminal a process is at, as they are now, in the words of `screen.py`. */
export function settingsAt(pid: number): string {
  const tty = Bun.spawnSync(["ps", "-o", "tty=", "-p", String(pid)])
    .stdout.toString()
    .trim();
  const read = Bun.spawnSync([PYTHON, "-I", SCREEN, "--modes"], { stdin: Bun.file(`/dev/${tty}`) });
  return read.stdout.toString().trim();
}
/** Where there is none, the tests at a terminal are skipped. */
export const HAS_TERMINAL_TOOL = PYTHON_FOUND !== null;

/**
 * A check for the tests, run by `bun check.js`. It fails when its first argument says so or while
 * $LOG.broken exists, waits for $LOG.gate when asked, and may write the file it checks. While $LOG.arm exists it
 * makes git answer nothing to a question of status from then on (see `shimmedGit`).
 */
const CHECK = `
const { appendFileSync, existsSync, writeFileSync } = require("node:fs");
const log = process.env.LOG;
const does = process.argv[2];
appendFileSync(log, "checked\\n");
if (does === "fix") writeFileSync("file.txt", "fixed");
if (does === "wait") while (!existsSync(log + ".gate")) await Bun.sleep(50);
if (existsSync(log + ".arm")) writeFileSync(log + ".blind", "");
process.exit(does === "fail" || existsSync(log + ".broken") ? 3 : 0);
`;

/** Milliseconds on top of the grace of a stop that a wrapper has to finish its ladder (TERM, look, KILL, last look). */
const STOP_MARGIN = 5000;
/** Milliseconds a program started by a test has to end when it is asked to: a hang after that is a defect of the test. */
const STOP_BOUND = PATIENCE.grace + STOP_MARGIN;

/** What a program of `TestMachine.program` does with a TERM: nothing, log it, or log it and end. */
type TermIs = "ignored" | "logged" | "ends";

/**
 * Milliseconds that a program which logs a TERM stays after its ending signal, so that it can log a TERM that came
 * late. A bound, not a proof: a TERM that comes later than this is missed (the test passes when it should not), and
 * a TERM that nobody gave is never logged, so the window cannot make a test fail by itself.
 */
const STRAY_TERM_WINDOW = 300;

const TERM_PROGRAMS: Record<TermIs, { handler: string; windowAfterEnd: number }> = {
  ignored: { handler: 'process.on("SIGTERM", () => {});', windowAfterEnd: 0 },
  logged: {
    handler: 'process.on("SIGTERM", () => log("term"));',
    windowAfterEnd: STRAY_TERM_WINDOW,
  },
  ends: {
    handler: 'process.on("SIGTERM", () => { log("term"); process.exit(0); });',
    windowAfterEnd: 0,
  },
};

/** A signal that a program of `TestMachine.program` ends on: it logs `marker`, then ends by `status`. */
interface EndingSignal {
  signal: "SIGINT" | "SIGHUP";
  marker: string;
  status: number;
}

/** What a program of `TestMachine.program` does: how it handles a TERM, and the signal it ends on, if any. */
interface SignalProgram {
  term: TermIs;
  ends?: EndingSignal;
}

/**
 * The source of a program that logs `ready` once it handles its signals, and the pid of its parent in
 * `$LOG.parent` before. It never forks: a shell that loops on `sleep` can lose a signal that arrives while it
 * forks. A TERM that follows a forwarded signal must be `ignored` by what waits for that signal, or it could end
 * the program before the signal is handled; elsewhere it is `logged`, so that a stray one shows in the log.
 */
function signalProgram({ term, ends }: SignalProgram): string {
  const { handler, windowAfterEnd } = TERM_PROGRAMS[term];
  const endsOn = ends
    ? `process.on("${ends.signal}", () => { log("${ends.marker}"); setTimeout(() => process.exit(${ends.status}), ${windowAfterEnd}); });`
    : "";
  return `
const { appendFileSync, writeFileSync } = require("node:fs");
const log = (text) => appendFileSync(process.env.LOG, text + "\\n");
${handler}
${endsOn}
writeFileSync(process.env.LOG + ".parent", String(process.ppid));
log("ready");
setInterval(() => {}, 1000);
`;
}

/** What an outer job sets: these tests may run inside one of the real queue. */
const SET_BY_A_JOB = Object.fromEntries(
  [JOB_VARIABLE, RUN_VARIABLE, ...Object.keys(limitedEnvironment({}, readLimits()))].map((name) => [
    name,
    undefined,
  ]),
);

/**
 * Where an agent may keep its folder instead of the home, and the folder it says its session started in: a test never
 * reaches those of who runs it.
 */
const NO_AGENT_ELSEWHERE = Object.fromEntries(
  AGENTS.flatMap(({ folderVariable, projectVariable }) =>
    [folderVariable, projectVariable ?? []].flat(),
  ).map((variable) => [variable, undefined]),
);

/** What a test gives a program it starts: the variables it sees (undefined takes one away). */
interface Given {
  env?: Record<string, string | undefined>;
  /** The folder the program runs in: the repository of the machine unless it says otherwise. */
  cwd?: string;
}

/** How `onScreen` runs a program: the size of its terminal, its environment, how the terminal ends or stalls. */
interface ScreenOptions {
  /** The file to load before the program. */
  preload?: string;
  rows?: number;
  columns?: number;
  env?: Record<string, string>;
  hangup?: boolean;
  /** Seconds the terminal takes no output, 0 for ever, or for ever and full before the program starts. */
  stall?: number | "from the start";
  program?: string;
}

/** What `status --json` tells that the tests read: the jobs of each lane, as the objects they are. */
interface StatusRead {
  lanes: {
    lane: unknown;
    running: Record<string, unknown>[];
    waiting: Record<string, unknown>[];
  }[];
}

/** What a test machine reaches outside itself, given at construction so that a test can replace each. */
interface Ports {
  /**
   * How it lists the processes and reads their folders (see `leftInHome`): the scan only. The ladders that stop
   * what it found (`stopTree`, `forceSessions`) and the reads of their starts use the real system.
   */
  system: System;
  /** How it removes its home at the end. */
  removeHome: (home: string) => void;
}

const REAL_PORTS: Ports = {
  system,
  removeHome: (home) => rmSync(home, { recursive: true, force: true }),
};

/** The arguments of `menisk run` for a shell script, whose `$@` are `args`. */
export const sh = (script: string, ...args: string[]) => {
  const named = args.length ? ["sh", ...args] : [];
  return ["--", "/bin/sh", "-c", script, ...named];
};

/**
 * A temporary home with its own queue and rules, and a repository to work in. It owns what it starts: every
 * process it starts, and everything those start, works in the repository, so that the home tells what is left of
 * the machine whatever put it outside its roots (see `stop`).
 */
export class TestMachine {
  readonly home = mkdtempSync(join(tmpdir(), "menisk-home-"));
  readonly repository = join(this.home, "repository");
  /** Outside of the repository: what a job writes in it does not change the content it checks. */
  readonly log = join(this.home, "log");
  /** What the machine started, with the process it was when it started: undefined when it had already ended. */
  readonly #started: { child: Bun.Subprocess; root: ProcessIdentity | undefined }[] = [];
  /** The leaders of the sessions that `abandonOne` made, ended with the machine. */
  readonly #leaders: ProcessIdentity[] = [];
  /** The home as the system spells it: macOS reports `/private/var/...` for a folder made under `/var/...`. */
  readonly #root = realpathSync(this.home);
  readonly #ports: Ports;
  #programs = 0;

  constructor(rules: object[] = [], ports: Partial<Ports> = {}) {
    this.#ports = { ...REAL_PORTS, ...ports };
    mkdirSync(join(this.home, ".menisk"));
    writeFileSync(join(this.home, ".menisk", "rules.json"), JSON.stringify({ rules }));
    createRepository(this.repository, { "file.txt": "one", "check.js": CHECK });
  }

  /**
   * Without a controlling terminal, as an agent's shell tool runs it, whatever terminal the tests run in:
   * a new session. `terminal` runs it on a pseudo-terminal instead (see `inTerminal`).
   */
  start(program: string[], given: Given & { input?: string } = {}) {
    return this.#spawn(program, given, new Blob([given.input ?? ""]));
  }

  /**
   * How a program tells what it does (`told.ts`): the file to load before it, the variable it needs, and the
   * figure of each thing of one kind that it told.
   */
  told() {
    const file = join(this.home, "told");
    return {
      preload: TELLS,
      env: { [TOLD]: file },
      figures: (kind: Told) =>
        writtenLines(file)
          .filter((line) => line.startsWith(`${kind} `))
          .map((line) => Number(line.slice(kind.length + 1))),
    };
  }

  /**
   * `menisk run` that tells each look it takes at the memory of its command. `measured` ends once it has taken a whole
   * one from then on: what the command already held is in what the wrapper saw of it.
   */
  underWatch(...args: string[]) {
    const { preload, env, figures } = this.told();
    const wrapper = this.start([...fromSources(preload), "run", ...args], { env });
    const measured = async () => {
      const enough = figures("look").length + LOOKS_FOR_A_WHOLE_ONE;
      await until(() => figures("look").length >= enough);
    };
    return { wrapper, measured };
  }

  /** As `start`, with a standard input that stays open for the test to write to. */
  startTyped(program: string[], given: Given = {}) {
    return this.#spawn(program, given, "pipe");
  }

  #spawn<In extends "pipe" | Blob>(program: string[], given: Given, stdin: In) {
    const child = Bun.spawn(program, {
      detached: true,
      cwd: given.cwd ?? this.repository,
      env: {
        ...process.env,
        ...SET_BY_A_JOB,
        ...NO_AGENT_ELSEWHERE,
        HOME: this.home,
        LOG: this.log,
        // A test never asks GitHub which version is the latest: the ones that look at it say where.
        MENISK_NO_UPDATE_CHECK: "1",
        ...(program.includes("status") ? { BUN_OPTIONS: `--preload=${NAMES_NOBODY}` } : {}),
        ...given.env,
      },
      stdin,
      stdout: "pipe",
      stderr: "pipe",
    });
    // Kept even when its identity cannot be read: a child the machine does not know is one no stop ends.
    let root: ProcessIdentity | undefined;
    try {
      root = identityOf(child.pid);
    } finally {
      this.#started.push({ child, root });
    }
    return child;
  }

  /** The command that runs a program of `bun` that handles signals as `what` says, written in the home. */
  async program(what: SignalProgram): Promise<readonly [string, string]> {
    const file = join(this.home, `program-${this.#programs++}.js`);
    await Bun.write(file, signalProgram(what));
    return [process.execPath, file];
  }

  /** The pid of the parent of the program, as it logged it. */
  parentOfProgram(): number {
    return Number(readFileSync(`${this.log}.parent`, "utf8"));
  }

  menisk(...args: string[]) {
    return this.start([MAIN, ...args]);
  }

  /**
   * `menisk run` with a time limit that passes only once the test says, by `endLimit`: the job says first that it is
   * ready, however long the machine takes to set it up.
   */
  underHeldLimit(...args: string[]) {
    return this.underHeldLimitIn([], ...args);
  }

  /** As `underHeldLimit`, started by `shell`, which is given the program and its arguments. */
  underHeldLimitIn(shell: readonly string[], ...args: string[]) {
    const file = `${this.log}.limit`;
    const limit = ["--timeout", String(HELD_LIMIT_MINUTES)];
    const wrapper = this.start([...shell, ...fromSources(HELD_CLOCK), "run", ...limit, ...args], {
      env: { [CLOCK_RUNS_ONCE]: file },
    });
    return { wrapper, endLimit: () => writeFileSync(file, "") };
  }

  /** Ends what runs `UNTIL_ENDED`. */
  endJob(): void {
    writeFileSync(`${this.log}.end`, "");
  }

  /** As `menisk`, run from another folder. */
  meniskIn(cwd: string, ...args: string[]) {
    return this.start([MAIN, ...args], { cwd });
  }

  /**
   * The environment of a program whose git answers nothing to a question of status once $LOG.blind exists: the way
   * to make `contentOf` give no answer in a real repository.
   */
  shimmedGit(): NonNullable<Given["env"]> {
    const bin = join(this.home, "blind-bin");
    mkdirSync(bin, { recursive: true });
    const git = join(bin, "git");
    writeFileSync(
      git,
      `#!/bin/sh\ncase " $* " in *" status "*) [ -e "$LOG.blind" ] && exit 0;; esac\nexec ${Bun.which("git")} "$@"\n`,
      { mode: 0o755 },
    );
    return { PATH: `${bin}:${process.env.PATH}` };
  }

  /** The program with a controlling terminal, as in a person's shell; its first line of output is its pid. */
  inTerminal(...args: string[]) {
    return this.inTerminalWith({}, ...args);
  }

  /** As `inTerminal`, with the variables of `env` set over those of a test. */
  inTerminalWith(env: NonNullable<Given["env"]>, ...args: string[]) {
    return this.inTerminalRunning([MAIN, ...args], env);
  }

  /** As `inTerminalWith`, for any program in place of `menisk`. */
  inTerminalRunning(program: string[], env: NonNullable<Given["env"]> = {}) {
    return this.startTyped([...TERMINAL_TOOL, ...program], { env });
  }

  /**
   * `menisk` in a terminal of its own size that no coding agent is above, as a person's is (see `screen.py`): the
   * first line of output is the pid of its shell, the last three say whether it put the terminal settings back, what
   * they were before it (`settings=`) and how it ended, said through a file so that a terminal that takes no output
   * does not hide them. With `stall`, the terminal takes no output for that many seconds, for ever if it is 0.
   * `program` is the file that runs, `menisk` by default. `CLAUDE_PID` is cleared: the tests may run under that agent.
   */
  onScreen(args: string[], { program = MAIN, preload, ...options }: ScreenOptions = {}) {
    return this.#onScreen([...runtimeOn(program, ...(preload ? [preload] : [])), ...args], options);
  }

  /** As `onScreen`, for a shell that reads what is typed and has jobs (`fg`, `bg`); `menisk` is `"$MAIN"`. */
  shellOnScreen() {
    return this.#bashOnScreen(["-i"]);
  }

  /** As `shellOnScreen`, for a shell that runs `script` and ends; `args` are its `$1` and on. */
  scriptOnScreen(script: string, args: string[], options: Pick<ScreenOptions, "stall">) {
    return this.#bashOnScreen(["-c", script, "bash", ...args], options);
  }

  #bashOnScreen(args: string[], options: Pick<ScreenOptions, "stall"> = {}) {
    return this.#onScreen(["bash", "--noprofile", "--norc", ...args], {
      ...options,
      env: { MAIN, PS1: "" },
    });
  }

  #onScreen(
    command: string[],
    {
      rows = 30,
      columns = 100,
      env = {},
      hangup = false,
      stall,
    }: Omit<ScreenOptions, "program" | "preload">,
  ) {
    const size = [String(rows), String(columns)];
    return this.startTyped(
      [
        PYTHON,
        SCREEN,
        join(this.home, `outcome-${crypto.randomUUID()}`),
        ...(hangup
          ? ["--hangup"]
          : stall === "from the start"
            ? ["--full"]
            : stall === undefined
              ? []
              : ["--stall", String(stall)]),
        ...size,
        ...command,
      ],
      {
        env: { CLAUDE_PID: undefined, TERM: "xterm-256color", ...env },
      },
    );
  }

  /**
   * A running job whose `menisk run` is gone and whose command still lives (a `sleep` of the machine), started
   * `startedAgo` milliseconds ago and with a limit of `LEFT_LIMIT_MINUTES`. The queue is made by this call: a test of a
   * queue that must not be made does not call it.
   */
  leaveOneBehind(startedAgo: number): number {
    const command = identityOf(this.start(["sleep", "99"]).pid);
    const store = openQueue(join(this.home, ".menisk", "queue.db"), simulatedProcess());
    const now = clock.now();
    const id = inAct(store, () => {
      const run = this.#goneRun();
      const id = store.jobs.add({ ...leftJob(startedAgo, now), ...run });
      store.jobs.start(id, 1, readingAgo(startedAgo, now));
      if (command) store.jobs.holdFor(run, command);
      return id;
    });
    store.close();
    return id;
  }

  /**
   * A running job whose run and command are gone and whose container, a session of its own with one `sleep` in
   * it, lives and is held by nobody: started `startedAgo` milliseconds ago, with the limit of `leaveOneBehind`.
   */
  async abandonOne(startedAgo: number): Promise<number> {
    const identity = await this.#sessionOfOneSleep();
    this.#leaders.push(identity);
    const store = openQueue(join(this.home, ".menisk", "queue.db"), simulatedProcess());
    const now = clock.now();
    const id = inAct(store, () => {
      const run = this.#goneRun();
      const id = store.jobs.add({ ...leftJob(startedAgo, now), ...run });
      store.jobs.start(id, 1, readingAgo(startedAgo, now));
      store.jobs.holdContainer({
        container: sessionOf(identity),
        wrapper: run,
        command: GONE_COMMAND,
        startedAt: now.wall - startedAgo,
      });
      return id;
    });
    store.close();
    return id;
  }

  /**
   * A command in a session of its own, whose parent has ended, started in the repository and recorded nowhere, as a
   * wrapper that ended leaves it. The pid of its leader: a test of `stop`, which must find it and fail.
   */
  async strandOne(): Promise<number> {
    return (await this.#sessionOfOneSleep()).pid;
  }

  #gone = 0;
  /** A run that is gone, its own for each job left in the queue: a write goes to the row of one run. */
  #goneRun(): ProcessIdentity {
    this.#gone += 1;
    return { ...GONE_RUN, born: `${GONE_RUN.born} ${this.#gone}` };
  }

  /** The leader of a session of one `sleep`, in the repository, whose maker has ended. */
  async #sessionOfOneSleep(): Promise<ProcessIdentity> {
    const made = Bun.spawn([PYTHON, "-c", SESSION_OF_ONE_SLEEP], {
      cwd: this.repository,
      stdout: "pipe",
    });
    const leader = Number((await new Response(made.stdout).text()).trim());
    const identity = identityOf(leader);
    if (!identity) throw new Error("the leader of the session is gone");
    return identity;
  }

  /**
   * Writes over a part of the queue's file, its header first unless told otherwise: what a program then meets cannot
   * be used. Gives the repair in place: the bytes that were there are written back.
   */
  damageQueue(at = 0, length = 32768): () => void {
    const path = join(this.home, ".menisk", "queue.db");
    const before = readFileSync(path);
    const file = openSync(path, "r+");
    writeSync(file, Buffer.alloc(length, 7), 0, length, at);
    closeSync(file);
    // Written over in place: whoever holds the file open holds the repaired one.
    return () => writeFileSync(path, before);
  }

  /** Reads the queue as it is now, for what the program does not say: no row while the queue is not made. */
  rows<T>(sql: string): T[] {
    const path = join(this.home, ".menisk", "queue.db");
    if (!existsSync(path)) return [];
    const db = new Database(path, { readonly: true });
    try {
      // A program writes at the same time: reading waits for it, as a program of Menisk does.
      db.run("pragma busy_timeout = 5000");
      // The file lies a moment before its schema, which is made in one act: no table is no queue yet.
      if (db.query("select 1 from sqlite_master").get() === null) return [];
      return db.query<T, []>(sql).all();
    } finally {
      db.close();
    }
  }

  result(child: Parameters<typeof endOf>[0]) {
    return endOf(child);
  }

  /** `menisk run` to its end. */
  run(...args: string[]) {
    return this.result(this.menisk("run", ...args));
  }

  async status(): Promise<StatusRead> {
    const { output, errors, code } = await this.result(this.menisk("status", "--json"));
    // A diagnostic, not a fix: a `status --json` that is not JSON says why, where a parse error says nothing.
    if (code !== 0)
      throw new Error(
        `status --json exited ${code}: stdout ${JSON.stringify(output)}, stderr ${JSON.stringify(errors)}`,
      );
    const told = parseJson(output);
    return {
      lanes: jsonObjects(jsonAt(told, "lanes")).map((lane) => ({
        lane: lane.lane,
        running: jsonObjects(lane.running),
        waiting: jsonObjects(lane.waiting),
      })),
    };
  }

  /** The lines the jobs wrote in $LOG. */
  logged(): string[] {
    return writtenLines(this.log);
  }

  /**
   * Asked to stop, a wrapper takes its own children with it. When one does not end in time, the sessions of the
   * wrappers are forced (see `forceSessions`) and the test fails: a hang is a defect, not something to clean up
   * silently. The sessions that `abandonOne` made are forced with them, as the end of the machine. Then what still
   * works in the home after the bound (see `leftInHome`) is stopped and named, and fails the test: a command that
   * its wrapper left behind is in no root. What outlives a force fails the test too. The home is removed in any
   * case, and its removal never hides the first failure: it becomes its `cause`, or, when the failure already
   * carries one, the two are thrown together as an `AggregateError`, the failure first.
   */
  async stop(): Promise<void> {
    const started = this.#started.splice(0);
    const abandoned = this.#leaders.splice(0);
    let failure: Error | undefined;
    try {
      await this.#end(started, abandoned);
    } catch (error) {
      failure = error instanceof Error ? error : new Error(String(error));
    }
    try {
      this.#ports.removeHome(this.home);
    } catch (removal) {
      if (!failure) throw removal;
      // The first failure wins; a cause it already carries is kept, so the two are told together.
      if (failure.cause !== undefined)
        throw new AggregateError([failure, removal], failure.message);
      failure.cause = removal;
    }
    if (failure) throw failure;
  }

  async #end(
    started: { child: Bun.Subprocess; root: ProcessIdentity | undefined }[],
    abandoned: ProcessIdentity[],
  ): Promise<void> {
    for (const { child } of started) child.kill("SIGTERM");
    const late = await lateAfter(started.map(({ child }) => child));
    const stragglers = late.length === 0 ? [] : started.flatMap(({ root }) => (root ? [root] : []));
    const [stuck, ended] = await Promise.all([forceSessions(stragglers), forceSessions(abandoned)]);
    const left = await this.#endWhatIsLeft();
    const survivors = [...stuck.survivors, ...ended.survivors, ...left.survivors];
    if (survivors.length > 0) {
      throw new Error(`these outlived SIGKILL by ${STOP_BOUND} ms: ${survivors.join(", ")}`);
    }
    if (late.length > 0) {
      throw new Error(
        `these did not end within ${STOP_BOUND} ms: ${late.join(", ")}, and were killed: ${stuck.forced.join(", ")}`,
      );
    }
    if (left.named.length > 0) {
      throw new Error(`left behind in the test's home: ${left.named.join(", ")}`);
    }
  }

  /**
   * Waits the bound for the home to empty (a holder that ends with its wrapper, a daemon that was just killed),
   * stops and names only what remains, then waits for it to be gone. A system that cannot list its processes fails
   * the stop: a machine that cannot say what it left cannot say it left none.
   */
  async #endWhatIsLeft(): Promise<{ named: string[]; survivors: number[] }> {
    const inHome = () => leftInHome(this.#ports.system, this.#root);
    const emptied = () => inHome().length === 0;
    if (await within(emptied, STOP_BOUND)) return { named: [], survivors: [] };
    const left = inHome();
    const named = left.map(({ pid }) => `${pid} ${basename(this.#ports.system.pathOf(pid))}`);
    await Promise.all(left.map((one) => stopTree(one, PATIENCE.grace)));
    const gone = await within(emptied, STOP_BOUND);
    return { named, survivors: gone ? [] : inHome().map(({ pid }) => pid) };
  }
}

/**
 * The processes working in `root` or below it, as identities. A process is read as its start, its folder, its start
 * again, and kept only when the two starts are the same, so that a pid given again between the reads is never taken
 * for one of the home. The separator is part of the rule: `home-ab` is not inside `home-a`.
 */
export function leftInHome(from: System, root: string): ProcessIdentity[] {
  return from.pids().flatMap((pid) => {
    const born = from.startOf(pid);
    if (born === undefined) return [];
    const folder = from.cwdOf(pid);
    const inside = folder !== undefined && (folder === root || folder.startsWith(root + sep));
    return inside && from.startOf(pid) === born ? [{ pid, born }] : [];
  });
}

/** The pids of the children that have not ended once the bound has passed: the harness never waits without one. */
async function lateAfter(children: readonly Bun.Subprocess[]): Promise<number[]> {
  const late = () =>
    children.filter(({ exitCode, signalCode }) => exitCode === null && signalCode === null);
  await within(() => late().length === 0, STOP_BOUND);
  return late().map(({ pid }) => pid);
}

/** The session that a root of the machine leads: `detached` starts each in a session of its own. */
export function sessionOf({ pid, born }: ProcessIdentity): Container {
  return { kind: "session", id: pid, born };
}

/** The force of the session of a root: the roster of a stop holds what it found, as in the program. */
export interface Force {
  root: ProcessIdentity;
  roster: Roster;
}

/** The force of each of these roots, with nothing found yet. */
export function forcesOf(roots: readonly ProcessIdentity[]): Force[] {
  return roots.map((root) => ({ root, roster: new Roster() }));
}

/**
 * What is left of a session that is forced: the root while it is the process it was, and the members of its session.
 * The root stands as the wrapper the port asks for (see `Containers.members`): a session of the machine has no other
 * process that watches it.
 */
function leftOf({ root, roster }: Force): number[] {
  return [...rootOf(root), ...membersOf(sessionOf(root), root, roster)];
}

/**
 * Forces the sessions of these roots with one step of the stop of a container (see `forceOnce`), which reaches every
 * process they hold, at a terminal too, then waits until nothing of them is left. Gives what they held when forced,
 * and what is still there after the bound. A system that cannot list its processes fails every root alike (see
 * `NoAnswer`), so the first failure ends the force.
 */
export async function forceSessions(
  roots: readonly ProcessIdentity[],
): Promise<{ forced: number[]; survivors: number[] }> {
  const forces = forcesOf(roots);
  const forced = forces.flatMap(leftOf);
  for (const { root, roster } of forces) forceOnce(sessionOf(root), root, roster);
  return { forced, survivors: await leftAfter(forces) };
}

/**
 * What is left of these sessions once all they held has ended or the bound has passed: a SIGKILL ends a process a
 * moment after it is sent, not when `kill` returns.
 */
export async function leftAfter(forces: readonly Force[]): Promise<number[]> {
  const left = () => forces.flatMap(leftOf);
  await within(() => left().length === 0, STOP_BOUND);
  return left();
}
