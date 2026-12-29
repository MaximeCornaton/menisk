import { execFileSync } from "node:child_process";
import { cpSync, readFileSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { type Ended, type Launch, launch } from "./launch.ts";
import { BALANCED } from "./names.ts";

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
const forget = () => rmSync(dataFolder(), { recursive: true, force: true });
/** Gives Menisk what it knew once taught, and nothing of what it did since. */
function restore(taught: string): void {
  forget();
  cpSync(taught, dataFolder(), { recursive: true });
}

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

/** What Menisk will book for each command, in the log: the proof that it learned them. */
function explain(program: string, commands: readonly Launch[]): void {
  for (const { command, folder } of commands) {
    const known = execFileSync(program, ["explain", "--", ...command], {
      cwd: folder,
      encoding: "utf8",
    });
    console.log(known.trim());
  }
}

/**
 * Has Menisk measure each command, once for all the rounds, and keeps what it learned in `taught`.
 * A command that fails here is no command to measure with.
 */
export async function teach(
  program: string,
  commands: readonly Launch[],
  taught: string,
): Promise<void> {
  forget();
  for (const command of commands) {
    for (let n = 0; n < RUNS_TO_LEARN; n++) {
      const { ok } = await through(program)(command, new AbortController().signal);
      if (!ok) {
        console.log(readFileSync(command.log, "utf8").slice(-LOG_TAIL));
        throw new Error(`void: ${command.command.join(" ")} fails while taught`);
      }
    }
  }
  explain(program, commands);
  rmSync(taught, { recursive: true, force: true });
  cpSync(dataFolder(), taught, { recursive: true });
}

/** Says what Menisk knows of the commands, as it will start each of its runs. */
export function recall(program: string, commands: readonly Launch[], taught: string): void {
  restore(taught);
  explain(program, commands);
}

/** Menisk in the mode it starts in, which is `balanced`. */
export function menisk(program: string, taught: string): Contender {
  return {
    name: BALANCED,
    queue: join(dataFolder(), "queue.db"),
    start: () => {
      restore(taught);
      const told = execFileSync(program, ["mode"], { encoding: "utf8" }).trim();
      console.log(told);
      // Its answer starts with the mode, then its age for one set earlier.
      if (!told.startsWith(BALANCED)) throw new Error(`void: the mode is not ${BALANCED}: ${told}`);
      return through(program);
    },
  };
}
