import { Database } from "bun:sqlite";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readCapacity } from "../../src/adapters/machine.ts";
import { onWindows } from "../../src/adapters/system.ts";
import type { QueueStatus } from "../../src/app/queue-status.ts";
import { limitedEnvironment } from "../../src/domain/workers.ts";
import { createRepository } from "../repository.ts";

export const MAIN = join(import.meta.dir, "..", "..", "src", "cli", "main.ts");
/** The program as a command: Windows does not run a script by its first line. */
export const MENISK = onWindows ? [process.execPath, "--no-env-file", MAIN] : [MAIN];
const TERMINAL = join(import.meta.dir, "terminal.py");
/** A terminal for a test is made by python3; where there is none, those tests are skipped. */
export const HAS_TERMINAL_TOOL = !onWindows && Bun.which("python3") !== null;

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

/** What an outer job sets: these tests may run inside one of the real queue. */
const SET_BY_A_JOB = Object.fromEntries(
  ["MENISK_JOB", ...Object.keys(limitedEnvironment({}, readCapacity()))].map((name) => [
    name,
    undefined,
  ]),
);

/** A temporary home with its own queue and rules, and a repository to work in. */
export class TestMachine {
  readonly home = mkdtempSync(join(tmpdir(), "menisk-home-"));
  readonly repository = join(this.home, "repository");
  /** Outside of the repository: what a job writes in it does not change the content it checks. */
  readonly log = join(this.home, "log");
  readonly #started: Bun.Subprocess[] = [];

  constructor(rules: object[] = []) {
    mkdirSync(join(this.home, ".menisk"));
    writeFileSync(join(this.home, ".menisk", "rules.json"), JSON.stringify({ rules }));
    createRepository(this.repository, { "file.txt": "one", "check.js": CHECK });
  }

  /**
   * Without a controlling terminal, as an agent's shell tool runs it, whatever terminal the tests run in:
   * a new session. `terminal` runs it on a pseudo-terminal instead (see `inTerminal`).
   */
  start(
    inputProgram: string[],
    given: { env?: Record<string, string>; input?: string | "typed" } = {},
  ) {
    // Windows runs a script by its interpreter, not by its first line.
    const program = inputProgram[0] === MAIN ? [...MENISK, ...inputProgram.slice(1)] : inputProgram;
    const child = Bun.spawn(program, {
      detached: true,
      cwd: this.repository,
      env: {
        ...process.env,
        ...SET_BY_A_JOB,
        HOME: this.home,
        USERPROFILE: this.home,
        LOG: this.log,
        // A test never asks GitHub which version is the latest: the ones that look at it say where.
        MENISK_NO_UPDATE_CHECK: "1",
        ...given.env,
      },
      stdin: given.input === "typed" ? "pipe" : new Blob([given.input ?? ""]),
      stdout: "pipe",
      stderr: "pipe",
    });
    this.#started.push(child);
    return child;
  }

  menisk(...args: string[]) {
    return this.start([process.execPath, "--no-env-file", MAIN, ...args]);
  }

  /** The program with a controlling terminal, as in a person's shell; its first line of output is its pid. */
  inTerminal(...args: string[]) {
    return this.start(["python3", TERMINAL, MAIN, ...args], { input: "typed" });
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

  async result(child: ReturnType<TestMachine["start"]>) {
    const [output, errors, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    return { output, errors, code };
  }

  async status(): Promise<QueueStatus> {
    return JSON.parse((await this.result(this.menisk("status", "--json"))).output);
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
