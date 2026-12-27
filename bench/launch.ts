import { spawn } from "node:child_process";

export interface Launch {
  command: readonly string[];
  folder: string;
  env: Record<string, string | undefined>;
}

/** Runs one command in a process group of its own, and says whether it ended well. The one door to a process. */
export function launch({ command, folder, env }: Launch, stop: AbortSignal): Promise<boolean> {
  const [program = "", ...args] = command;
  return new Promise((resolve) => {
    if (stop.aborted) return resolve(false);
    const child = spawn(program, args, { cwd: folder, env, stdio: "ignore", detached: true });
    const end = () => {
      if (child.pid !== undefined) process.kill(-child.pid, "SIGTERM");
    };
    stop.addEventListener("abort", end, { once: true });
    const settle = (ok: boolean) => {
      stop.removeEventListener("abort", end);
      resolve(ok);
    };
    child.on("error", () => settle(false));
    child.on("exit", (code) => settle(code === 0));
  });
}
