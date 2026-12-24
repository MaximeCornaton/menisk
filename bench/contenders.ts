import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync } from "node:fs";
import { availableParallelism, tmpdir, totalmem } from "node:os";
import { join } from "node:path";
import { launch } from "./launch.ts";
import type { Job } from "./workload.ts";

/** One way to decide when a job starts. */
export interface Contender {
  name: string;
  /** What must be done once before a run of these jobs; gives what starts one of them. */
  open(jobs: readonly Job[]): Promise<Starter>;
}

/** Starts one job when its turn comes, and says whether it ended well. */
export type Starter = (job: Job, stop: AbortSignal) => Promise<boolean>;

/** The environment of a job: that of the benchmark, without the place a queue around it may have given. */
function jobEnv(extra: Record<string, string> = {}): Record<string, string | undefined> {
  const { MENISK_JOB: _, ...env } = process.env;
  return { ...env, ...extra };
}

const direct: Starter = (job, stop) => launch({ ...job, env: jobEnv() }, stop);

/** As many jobs at once as there are slots, first come first served, at no cost: the rival at its best. */
export function slots(name: string, count: number): Contender {
  return {
    name,
    open: async () => {
      let free = count;
      const waiting: (() => void)[] = [];
      return async (job, stop) => {
        if (free > 0) free--;
        else await new Promise<void>((resolve) => waiting.push(resolve));
        try {
          return await direct(job, stop);
        } finally {
          const next = waiting.shift();
          if (next) next();
          else free++;
        }
      };
    },
  };
}

/** The share of the memory that GNU parallel is told to find free before it starts a job. */
const FREE_WANTED = 0.25;
const BYTES_PER_GIB = 1024 ** 3;

/** GNU parallel as a queue across callers (`sem`), one slot per core and a floor of free memory. */
export function gnuParallel(): Contender {
  let runs = 0;
  return {
    name: "GNU parallel --memfree",
    open: async () => {
      const id = `bench-${process.pid}-${runs++}`;
      const free = `${Math.round((totalmem() / BYTES_PER_GIB) * FREE_WANTED)}G`;
      return (job, stop) =>
        launch(
          {
            command: [
              ...["parallel", "--semaphore", "--fg", "--id", id],
              ...["--jobs", String(availableParallelism()), "--memfree", free, "--"],
              ...job.command,
            ],
            folder: job.folder,
            env: jobEnv(),
          },
          stop,
        );
    },
  };
}

/** Passing runs of a command before Menisk books what it measured. */
const RUNS_TO_LEARN = 3;

/** What Menisk knows of the jobs when a run starts, and what it is told of them. */
export interface Knowledge {
  /** It has run each command before, in a HOME of its own. */
  learned: boolean;
  /** GB announced with every job, in place of what Menisk would book. */
  announced?: number;
}

export function menisk(name: string, program: string, knowledge: Knowledge): Contender {
  /** The data folder of the learning, made once and copied for each run. */
  let taught: string | undefined;
  const newHome = () => mkdtempSync(join(tmpdir(), "bench-home-"));
  const envOf = (home: string) => jobEnv({ HOME: home, MENISK_NO_UPDATE_CHECK: "1" });
  const starter =
    (home: string): Starter =>
    (job, stop) => {
      const cost = knowledge.announced;
      const announced = cost === undefined ? [] : ["--cost", String(cost)];
      return launch(
        {
          command: [program, "run", ...announced, "--", ...job.command],
          folder: job.folder,
          env: envOf(home),
        },
        stop,
      );
    };
  const teach = async (jobs: readonly Job[]) => {
    const home = newHome();
    const run = starter(home);
    // Copies of one repository share its history: a command is taught once, whichever copy asks it.
    const commands = new Map(jobs.map((job) => [JSON.stringify(job.command), job]));
    for (const job of commands.values()) {
      for (let n = 0; n < RUNS_TO_LEARN; n++) await run(job, new AbortController().signal);
      // What it will book, in the log: the proof that it learned.
      const known = execFileSync(program, ["explain", "--", ...job.command], {
        cwd: job.folder,
        env: envOf(home),
        encoding: "utf8",
      });
      console.log(known.trim());
    }
    return home;
  };
  return {
    name,
    open: async (jobs) => {
      const home = newHome();
      if (knowledge.learned) {
        taught ??= await teach(jobs);
        cpSync(taught, home, { recursive: true });
      }
      return starter(home);
    },
  };
}
