import { Database } from "bun:sqlite";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, delimiter, join, sep } from "node:path";
import { clock } from "../../src/adapters/clock.ts";
import { jobContainers, membersOf, stopMembers } from "../../src/adapters/containers.ts";
import { readCapacity } from "../../src/adapters/machine.ts";
import {
  identityOf,
  lookAtProcesses,
  rootOf,
  startsOf,
  stopTree,
} from "../../src/adapters/processes.ts";
import { QueueStore } from "../../src/adapters/queue-store.ts";
import { system } from "../../src/adapters/system.ts";
import { sessionLedBy } from "../../src/domain/container.ts";
import { PATIENCE } from "../../src/domain/end-of-place.ts";
import { parseJson } from "../../src/domain/json.ts";
import { heldBy, type ProcessIdentity } from "../../src/domain/processes.ts";
import type { System } from "../../src/domain/system.ts";
import { limitedEnvironment } from "../../src/domain/workers.ts";
import { homeEnv } from "../children.ts";
import { onWindows } from "../platform.ts";
import { createRepository } from "../repository.ts";
import {
  GONE_COMMAND,
  GONE_RUN,
  inAct,
  jsonAt,
  jsonObjects,
  leftJob,
  readingAgo,
  simulatedProcess,
} from "../support.ts";
import { within } from "../until.ts";
import { writtenLines } from "../written.ts";

export const MAIN = join(import.meta.dir, "..", "..", "src", "cli", "main.ts");
/** The program as a command: Windows does not run a script by its first line. */
export const MENISK = onWindows ? [process.execPath, "--no-env-file", MAIN] : [MAIN];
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
const TERMINAL = join(import.meta.dir, "terminal.py");
const GIT_SHIM = join(import.meta.dir, "git-shim.ts");

/** Makes a program of `bun` of a script. */
function compile(script: string, program: string): void {
  const build = Bun.spawnSync([
    process.execPath,
    "build",
    "--compile",
    script,
    "--outfile",
    program,
  ]);
  if (!build.success) throw new Error(`the build of ${script} failed: ${build.stderr.toString()}`);
}
const SCREEN = join(import.meta.dir, "screen.py");
/** A terminal for a test is made by python3; where there is none, those tests are skipped. */
export const HAS_TERMINAL_TOOL = !onWindows && Bun.which("python3") !== null;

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

/** Milliseconds that a question of status takes while $LOG.slow exists. */
export const SLOW_GIT = 1000;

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
  ["MENISK_JOB", ...Object.keys(limitedEnvironment({}, readCapacity()))].map((name) => [
    name,
    undefined,
  ]),
);

/** What a test gives a program it starts: the variables it sees (undefined takes one away). */
interface Given {
  env?: Record<string, string | undefined>;
  /** The folder the program runs in: the repository of the machine unless it says otherwise. */
  cwd?: string;
}

/** How `onScreen` runs a program: the size of its terminal, its environment, how the terminal ends or stalls. */
interface ScreenOptions {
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

  /** A PATH that finds `menisk`, as one where it is installed does: a program that does nothing, in front of the PATH. */
  pathWithMenisk(): string {
    const bin = join(this.home, "bin");
    mkdirSync(bin, { recursive: true });
    // What the PATH finds on Windows is menisk.exe.
    writeFileSync(join(bin, onWindows ? "menisk.exe" : "menisk"), "#!/bin/sh\n", { mode: 0o755 });
    return `${bin}${delimiter}${process.env.PATH}`;
  }

  /**
   * Without a controlling terminal, as an agent's shell tool runs it, whatever terminal the tests run in:
   * a new session. `terminal` runs it on a pseudo-terminal instead (see `inTerminal`).
   */
  start(program: string[], given: Given & { input?: string } = {}) {
    return this.#spawn(program, given, new Blob([given.input ?? ""]));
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
        ...homeEnv(this.home),
        LOG: this.log,
        // A test never asks GitHub which version is the latest: the ones that look at it say where.
        MENISK_NO_UPDATE_CHECK: "1",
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
    return this.start([...MENISK, ...args]);
  }

  /** As `menisk`, run from another folder. */
  meniskIn(cwd: string, ...args: string[]) {
    return this.start([...MENISK, ...args], { cwd });
  }

  /**
   * The environment of a program whose git answers a question of status late while $LOG.slow exists, and nothing
   * once $LOG.blind exists: the ways to make `contentOf` slow, or give no answer, in a real repository.
   */
  shimmedGit(): NonNullable<Given["env"]> {
    const bin = join(this.home, "blind-bin");
    mkdirSync(bin, { recursive: true });
    // Windows runs no script by its first line, and looks for git.exe: there the shim is a compiled program.
    if (onWindows) compile(GIT_SHIM, join(bin, "git.exe"));
    else {
      const script = `#!/bin/sh\nexec "${process.execPath}" "${GIT_SHIM}" "$@"\n`;
      writeFileSync(join(bin, "git"), script, { mode: 0o755 });
    }
    return {
      PATH: `${bin}${delimiter}${process.env.PATH}`,
      REAL_GIT: Bun.which("git") ?? "git",
      SLOW_GIT_MS: String(SLOW_GIT),
    };
  }

  /** The program with a controlling terminal, as in a person's shell; its first line of output is its pid. */
  inTerminal(...args: string[]) {
    return this.inTerminalWith({}, ...args);
  }

  /** As `inTerminal`, with the variables of `env` set over those of a test. */
  inTerminalWith(env: NonNullable<Given["env"]>, ...args: string[]) {
    return this.inTerminalRunning([...MENISK, ...args], env);
  }

  /** As `inTerminalWith`, for any program in place of `menisk`. */
  inTerminalRunning(program: string[], env: NonNullable<Given["env"]> = {}) {
    return this.startTyped(["python3", TERMINAL, ...program], { env });
  }

  /**
   * `menisk` in a terminal of its own size that no coding agent is above, as a person's is (see `screen.py`): the
   * first line of output is the pid of its shell, the last two say whether it put the terminal settings back and
   * how it ended, said through a file so that a terminal that takes no output does not hide them. With `stall`, the
   * terminal takes no output for that many seconds, for ever if it is 0. `program` is the file that runs, `menisk` by
   * default. `CLAUDE_PID` is cleared: the tests may run
   * under that agent.
   */
  onScreen(args: string[], { program = MAIN, ...options }: ScreenOptions = {}) {
    return this.#onScreen(["bun", program, ...args], options);
  }

  /** As `onScreen`, for a shell that reads what is typed and has jobs (`fg`, `bg`); `menisk` is `"$BUN" "$MAIN"`. */
  shellOnScreen() {
    return this.#onScreen(["bash", "--noprofile", "--norc", "-i"], {
      env: { BUN: process.execPath, MAIN, PS1: "" },
    });
  }

  #onScreen(
    command: string[],
    { rows = 30, columns = 100, env = {}, hangup = false, stall }: Omit<ScreenOptions, "program">,
  ) {
    const size = [String(rows), String(columns)];
    return this.startTyped(
      [
        "python3",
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
    const store = new QueueStore(join(this.home, ".menisk", "queue.db"), simulatedProcess());
    const now = clock.now();
    const id = inAct(store, () => {
      const id = store.add(leftJob(startedAgo, now));
      store.start(id, 1, readingAgo(startedAgo, now));
      if (command) store.holdFor(id, command);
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
    const store = new QueueStore(join(this.home, ".menisk", "queue.db"), simulatedProcess());
    const now = clock.now();
    const id = inAct(store, () => {
      const id = store.add(leftJob(startedAgo, now));
      store.start(id, 1, readingAgo(startedAgo, now));
      store.holdContainer(id, {
        container: sessionLedBy(identity),
        wrapper: GONE_RUN,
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

  /** The leader of a session of one `sleep`, in the repository, whose maker has ended. */
  async #sessionOfOneSleep(): Promise<ProcessIdentity> {
    const made = Bun.spawn(["python3", "-c", SESSION_OF_ONE_SLEEP], {
      cwd: this.repository,
      stdout: "pipe",
    });
    const leader = Number((await new Response(made.stdout).text()).trim());
    const identity = identityOf(leader);
    if (!identity) throw new Error("the leader of the session is gone");
    return identity;
  }

  /** Reads the queue as it is now, for what the program does not say. */
  rows<T>(sql: string): T[] {
    const db = new Database(join(this.home, ".menisk", "queue.db"), { readonly: true });
    try {
      // A program writes at the same time: reading waits for it, as a program of Menisk does.
      db.run("pragma busy_timeout = 5000");
      return db.query<T, []>(sql).all();
    } finally {
      db.close();
    }
  }

  async result(
    child: Pick<Bun.Subprocess<"pipe", "pipe", "pipe">, "stdout" | "stderr" | "exited">,
  ) {
    const [output, errors, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    return { output, errors, code };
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
    const look = this.#ports.system.look();
    const named = left.map(({ pid }) => `${pid} ${basename(look.pathOf(pid))}`);
    await Promise.all(left.map((one) => stopTree(one, PATIENCE.grace)));
    const gone = await within(emptied, STOP_BOUND);
    return { named, survivors: gone ? [] : inHome().map(({ pid }) => pid) };
  }
}

/**
 * The processes working in `root` or below it, as identities. A process is read as its start and its folder in one
 * look, then its start again in another, and kept only when the two starts are the same, so that a pid given again
 * between the reads is never taken for one of the home. The separator is part of the rule: `home-ab` is not inside
 * `home-a`. Windows tells no folder (see `ProcessLook.cwdOf`): nothing is found there.
 */
export function leftInHome(from: System, root: string): ProcessIdentity[] {
  const before = from.look();
  const inside = before.processes().flatMap(({ pid }) => {
    const born = before.startOf(pid);
    if (born === undefined) return [];
    const folder = before.cwdOf(pid);
    const within = folder !== undefined && (folder === root || folder.startsWith(root + sep));
    return within ? [{ pid, born }] : [];
  });
  const after = from.look();
  return inside.filter(({ pid, born }) => after.startOf(pid) === born);
}

/** The pids of the children that have not ended once the bound has passed: the harness never waits without one. */
async function lateAfter(children: readonly Bun.Subprocess[]): Promise<number[]> {
  const late = () =>
    children.filter(({ exitCode, signalCode }) => exitCode === null && signalCode === null);
  await within(() => late().length === 0, STOP_BOUND);
  return late().map(({ pid }) => pid);
}

/**
 * What a command that leads its session holds now, itself included while it is the process it was: its session
 * where the system has containers, else the tree below it (see `heldBy`). Throws `NoAnswer` when the system does
 * not list its processes.
 */
export function holdingOf(root: ProcessIdentity): number[] {
  const look = lookAtProcesses();
  const roots = rootOf(look, root);
  if (jobContainers.available) return [...roots, ...membersOf(sessionLedBy(root), root)];
  return roots.length === 0 ? [] : heldBy(look.processes(), roots, startsOf(look));
}

/** Ends at once all that a command that leads its session holds (see `holdingOf`): a stop with no grace. */
async function forceHolding(root: ProcessIdentity): Promise<void> {
  if (jobContainers.available) stopMembers(sessionLedBy(root), root, true);
  else await stopTree(root, 0);
}

/**
 * Forces what these roots hold (see `forceHolding`), which reaches every process of their sessions, at a terminal too,
 * then waits until nothing of them is left. Gives what they held when forced, and what is still there after the
 * bound. A system that cannot list its processes fails every root alike (see `NoAnswer`), so the first failure ends
 * the force.
 */
export async function forceSessions(
  roots: readonly ProcessIdentity[],
): Promise<{ forced: number[]; survivors: number[] }> {
  const held = roots.flatMap(holdingOf).flatMap((pid) => identityOf(pid) ?? []);
  await Promise.all(roots.map(forceHolding));
  return { forced: held.map(({ pid }) => pid), survivors: await leftAfter(roots, held) };
}

/**
 * What is left of these sessions, and of what they held, once all of it has ended or the bound has passed: a SIGKILL
 * ends a process a moment after it is sent, not when `kill` returns. What was held is followed by name: a process in
 * a session of its own is a member only while its parent lives, so with the parent gone the session no longer tells it.
 */
export async function leftAfter(
  roots: readonly ProcessIdentity[],
  held: readonly ProcessIdentity[],
): Promise<number[]> {
  const left = () => {
    const look = lookAtProcesses();
    const named = held.flatMap((one) => rootOf(look, one));
    return [...new Set([...roots.flatMap(holdingOf), ...named])];
  };
  await within(() => left().length === 0, STOP_BOUND);
  return left();
}
