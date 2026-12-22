import { Database } from "bun:sqlite";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readCapacity } from "../../src/adapters/machine.ts";
import { identityOf } from "../../src/adapters/processes.ts";
import { QueueStore } from "../../src/adapters/queue-store.ts";
import { parseJson } from "../../src/domain/json.ts";
import { limitedEnvironment } from "../../src/domain/workers.ts";
import { createRepository } from "../repository.ts";
import { jsonAt, jsonObjects, LEFT_LIMIT_MINUTES } from "../support.ts";

export const MAIN = join(import.meta.dir, "..", "..", "src", "cli", "main.ts");
const TERMINAL = join(import.meta.dir, "terminal.py");
const SCREEN = join(import.meta.dir, "screen.py");
const FOREIGN_PID = 2_147_483_000;
/** A terminal for a test is made by python3; where there is none, those tests are skipped. */
export const HAS_TERMINAL_TOOL = Bun.which("python3") !== null;

/**
 * A check for the tests, run by `bun check.js`. It fails when its first argument says so or while
 * $LOG.broken exists, waits for $LOG.gate when asked, and may write the file it checks.
 */
const CHECK = `
const { appendFileSync, existsSync, writeFileSync } = require("node:fs");
const log = process.env.LOG;
const does = process.argv[2];
appendFileSync(log, "checked\\n");
if (does === "fix") writeFileSync("file.txt", "fixed");
if (does === "wait") while (!existsSync(log + ".gate")) await Bun.sleep(50);
process.exit(does === "fail" || existsSync(log + ".broken") ? 3 : 0);
`;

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
}

/** How `onScreen` runs a program: the size of its terminal, its environment, how the terminal ends or stalls. */
interface ScreenOptions {
  rows?: number;
  columns?: number;
  env?: Record<string, string>;
  hangup?: boolean;
  stall?: number;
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

/** A temporary home with its own queue and rules, and a repository to work in. */
export class TestMachine {
  readonly home = mkdtempSync(join(tmpdir(), "menisk-home-"));
  readonly repository = join(this.home, "repository");
  /** Outside of the repository: what a job writes in it does not change the content it checks. */
  readonly log = join(this.home, "log");
  readonly #started: Bun.Subprocess[] = [];
  #programs = 0;

  constructor(rules: object[] = []) {
    mkdirSync(join(this.home, ".menisk"));
    writeFileSync(join(this.home, ".menisk", "rules.json"), JSON.stringify({ rules }));
    createRepository(this.repository, { "file.txt": "one", "check.js": CHECK });
  }

  /**
   * Without a controlling terminal, as an agent's shell tool runs it, whatever terminal the tests run in:
   * a new session. `terminal` runs it on a pseudo-terminal instead (see `inTerminal`).
   */
  start(program: string[], given: Given & { input?: string } = {}) {
    return this.#spawn(program, given.env, new Blob([given.input ?? ""]));
  }

  /** As `start`, with a standard input that stays open for the test to write to. */
  startTyped(program: string[], given: Given = {}) {
    return this.#spawn(program, given.env, "pipe");
  }

  #spawn<In extends "pipe" | Blob>(program: string[], env: Given["env"], stdin: In) {
    const child = Bun.spawn(program, {
      detached: true,
      cwd: this.repository,
      env: {
        ...process.env,
        ...SET_BY_A_JOB,
        HOME: this.home,
        LOG: this.log,
        // A test never asks GitHub which version is the latest: the ones that look at it say where.
        MENISK_NO_UPDATE_CHECK: "1",
        ...env,
      },
      stdin,
      stdout: "pipe",
      stderr: "pipe",
    });
    this.#started.push(child);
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

  /** The program with a controlling terminal, as in a person's shell; its first line of output is its pid. */
  inTerminal(...args: string[]) {
    return this.inTerminalWith({}, ...args);
  }

  /** As `inTerminal`, with the variables of `env` set over those of a test. */
  inTerminalWith(env: NonNullable<Given["env"]>, ...args: string[]) {
    return this.startTyped(["python3", TERMINAL, MAIN, ...args], { env });
  }

  /**
   * `menisk` in a terminal of its own size that no coding agent is above, as a person's is (see `screen.py`): the
   * first line of output is the pid of its shell, the last two say whether it put the terminal settings back and
   * how it ended, said through a file so that a terminal that takes no output does not hide them. With `stall`, the
   * terminal takes no output for that many seconds, for ever if it is 0. `program` is the file that runs, `menisk` by
   * default. `CLAUDE_PID` is cleared: the tests may run
   * under that agent.
   */
  onScreen(
    args: string[],
    {
      rows = 30,
      columns = 100,
      env = {},
      hangup = false,
      stall,
      program = MAIN,
    }: ScreenOptions = {},
  ) {
    const size = [String(rows), String(columns)];
    return this.startTyped(
      [
        "python3",
        SCREEN,
        join(this.home, `outcome-${crypto.randomUUID()}`),
        ...(hangup ? ["--hangup"] : stall === undefined ? [] : ["--stall", String(stall)]),
        ...size,
        "bun",
        program,
        ...args,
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
    const store = new QueueStore(join(this.home, ".menisk", "queue.db"));
    const now = Date.now();
    const id = store.add({
      pid: FOREIGN_PID,
      born: "not any process",
      session: 1,
      class: "tests",
      task: "left",
      line: "sleep 99",
      folder: "/",
      content: null,
      priority: false,
      defaultCost: 1,
      givenCost: null,
      timeout: LEFT_LIMIT_MINUTES,
      queuedAt: now - startedAgo,
    });
    store.start(id, 1, now - startedAgo);
    if (command) store.holdFor(id, command);
    store.close();
    return id;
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
    const told = parseJson((await this.result(this.menisk("status", "--json"))).output);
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
    return existsSync(this.log) ? readFileSync(this.log, "utf8").trim().split("\n") : [];
  }

  /** Asked to stop, a wrapper takes its own children with it. */
  async stop(): Promise<void> {
    for (const child of this.#started) child.kill("SIGTERM");
    await Promise.all(this.#started.map((child) => child.exited));
    rmSync(this.home, { recursive: true });
  }
}
