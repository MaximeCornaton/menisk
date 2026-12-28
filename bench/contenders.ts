import { execFileSync } from "node:child_process";
import { cpSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { type Launch, launch } from "./launch.ts";

/** One way to decide when a command starts. */
export interface Contender {
  name: string;
  /** What it learns once before a run, from each distinct command of the agents. */
  teach?: (commands: readonly Launch[]) => Promise<void>;
  /** What starts the commands of one run, with nothing left of the run before. */
  start(): Starter;
}

/** Starts one command when its turn comes, and says whether it ended well. */
export type Starter = (command: Launch, stop: AbortSignal) => Promise<boolean>;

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

/**
 * Menisk as installed, `--fresh` so that no command is answered by a kept pass: an agent changes its files between two
 * checks, and here they do not change.
 */
export function menisk(
  name: string,
  program: string,
  { learned }: { learned: boolean },
): Contender {
  const taught = join(homedir(), ".menisk-taught");
  const forget = () => rmSync(dataFolder(), { recursive: true, force: true });
  const run: Starter = (command, stop) =>
    launch(
      {
        ...command,
        command: [program, "run", "--fresh", "--", ...command.command],
        env: unplaced(command.env),
      },
      stop,
    );
  const teach = async (commands: readonly Launch[]) => {
    forget();
    for (const command of commands) {
      for (let n = 0; n < RUNS_TO_LEARN; n++) {
        const ok = await run(command, new AbortController().signal);
        if (!ok) throw new Error(`void: ${command.command.join(" ")} fails while taught`);
      }
      // What it will book, in the log: the proof that it learned.
      const known = execFileSync(program, ["explain", "--", ...command.command], {
        cwd: command.folder,
        encoding: "utf8",
      });
      console.log(known.trim());
    }
    rmSync(taught, { recursive: true, force: true });
    cpSync(dataFolder(), taught, { recursive: true });
  };
  return {
    name,
    ...(learned && { teach }),
    start: () => {
      forget();
      if (learned) cpSync(taught, dataFolder(), { recursive: true });
      return run;
    },
  };
}
