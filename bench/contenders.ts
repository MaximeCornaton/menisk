import { execFileSync } from "node:child_process";
import { cpSync, readFileSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { type Ended, type Launch, launch } from "./launch.ts";
import { type BALANCED, FULL } from "./names.ts";

/** Characters of the output of a command that says why it failed. */
export const LOG_TAIL = 1500;

/** One way to decide when a command starts. */
export interface Contender {
  name: string;
  /** The file it writes of a run, kept beside the results. */
  queue?: string;
  /** What starts the commands of one run, with nothing left of the run before. */
  start(): Starter;
}

/** Starts one command when its turn comes, and says how it ended. */
export type Starter = (command: Launch, stop: AbortSignal) => Promise<Ended>;

/** The environment without the place a queue around the benchmark may have given. */
function unplaced(env: Launch["env"]): Launch["env"] {
  const { MENISK_JOB: _, ...rest } = env;
  return rest;
}

/** As many commands at once as there are slots, first come first served, at no cost: the rival at its best. */
export function slots(name: string, count: number): Contender {
  return {
    name,
    start: () => {
      let free = count;
      const waiting: (() => void)[] = [];
      return async (command, stop) => {
        if (free > 0) free--;
        else await new Promise<void>((resolve) => waiting.push(resolve));
        try {
          return await launch({ ...command, env: unplaced(command.env) }, stop);
        } finally {
          const next = waiting.shift();
          if (next) next();
          else free++;
        }
      };
    },
  };
}

/** Passing runs of a command before Menisk books what it measured. */
const RUNS_TO_LEARN = 3;

/** Where Menisk keeps what it knows. The commands keep the HOME of the machine under every contender. */
const dataFolder = () => join(homedir(), ".menisk");
/** What it knew once taught: every run of every mode starts from it. */
const taughtFolder = () => join(homedir(), ".menisk-taught");
const forget = () => rmSync(dataFolder(), { recursive: true, force: true });

/**
 * Menisk as installed, `--fresh` so that no command is answered by a kept pass: an agent changes its files between two
 * checks, and here they do not change.
 */
const through =
  (program: string): Starter =>
  (command, stop) =>
    launch(
      {
        ...command,
        command: [program, "run", "--fresh", "--", ...command.command],
        env: unplaced(command.env),
      },
      stop,
    );

/** Has Menisk measure each command, once for all its modes: a command that fails here voids the round. */
export async function teach(program: string, commands: readonly Launch[]): Promise<void> {
  forget();
  for (const command of commands) {
    for (let n = 0; n < RUNS_TO_LEARN; n++) {
      const { ok } = await through(program)(command, new AbortController().signal);
      if (!ok) {
        console.log(readFileSync(command.log, "utf8").slice(-LOG_TAIL));
        throw new Error(`void: ${command.command.join(" ")} fails while taught`);
      }
    }
    // What it will book, in the log: the proof that it learned.
    const known = execFileSync(program, ["explain", "--", ...command.command], {
      cwd: command.folder,
      encoding: "utf8",
    });
    console.log(known.trim());
  }
  rmSync(taughtFolder(), { recursive: true, force: true });
  cpSync(dataFolder(), taughtFolder(), { recursive: true });
}

/** A mode is set by a person: `script` gives the command the terminal it asks for. */
function choose(program: string, mode: string): void {
  execFileSync("script", ["-q", "/dev/null", program, "mode", mode], {
    stdio: ["ignore", "pipe", "inherit"],
  });
}

export function menisk(name: typeof BALANCED | typeof FULL, program: string): Contender {
  return {
    name,
    queue: join(dataFolder(), "queue.db"),
    start: () => {
      forget();
      cpSync(taughtFolder(), dataFolder(), { recursive: true });
      // Balanced is what goes without saying.
      if (name === FULL) choose(program, name);
      const told = execFileSync(program, ["mode"], { encoding: "utf8" }).trim();
      console.log(told);
      if (!told.includes(`${name}:`)) throw new Error(`void: the mode is not ${name}: ${told}`);
      return through(program);
    },
  };
}
