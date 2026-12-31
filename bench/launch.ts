import { spawn } from "node:child_process";
import { closeSync, openSync } from "node:fs";
import { constants } from "node:os";

export interface Launch {
  command: readonly string[];
  folder: string;
  env: Record<string, string | undefined>;
  /** The file its output goes to. */
  log: string;
  /** Told its process id, which is also the id of its group. */
  started?: (pid: number) => void;
}

/** How a command ended. */
export interface Ended {
  ok: boolean;
  /** Its exit code; null when a signal ended it or it could not start. */
  code: number | null;
  /** Ended by SIGKILL, which the benchmark never sends: the system did. */
  killed: boolean;
}

/** The exit code of a shell, or of a queue, whose command was ended by SIGKILL. */
const KILLED_CODE = 128 + constants.signals.SIGKILL;

/** Runs one command in a process group of its own, and says how it ended. The one door to a process. */
export function launch(
  { command, folder, env, log, started }: Launch,
  stop: AbortSignal,
): Promise<Ended> {
  const [program = "", ...args] = command;
  return new Promise((resolve) => {
    if (stop.aborted) return resolve({ ok: false, code: null, killed: false });
    const output = openSync(log, "w");
    const child = spawn(program, args, {
      cwd: folder,
      env,
      stdio: ["ignore", output, output],
      detached: true,
    });
    closeSync(output);
    if (child.pid !== undefined) started?.(child.pid);
    const end = () => {
      if (child.pid !== undefined) process.kill(-child.pid, "SIGTERM");
    };
    stop.addEventListener("abort", end, { once: true });
    const settle = (ended: Ended) => {
      stop.removeEventListener("abort", end);
      resolve(ended);
    };
    child.on("error", () => settle({ ok: false, code: null, killed: false }));
    child.on("exit", (code, signal) =>
      settle({ ok: code === 0, code, killed: signal === "SIGKILL" || code === KILLED_CODE }),
    );
  });
}
