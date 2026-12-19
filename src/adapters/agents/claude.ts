import { lstatSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { system } from "../system.ts";
import type { Agent } from "./agent.ts";
import { answerPreToolUse, askPreToolUse } from "./pre-tool-use.ts";
import { preToolUseShape } from "./pre-tool-use-shape.ts";

function claudeFolder(): string {
  return process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
}

/** A session file is a few hundred bytes: anything larger is not one, and is never read. */
const SESSION_FILE_MAX = 64 * 1024;
const ASK_PS = 1000;

/** When the system says the process started, as `ps` writes it: "Thu Dec 17 08:22:47 2026". */
async function startedAccordingToPs(pid: number): Promise<string | undefined> {
  try {
    const child = Bun.spawn(["ps", "-o", "lstart=", "-p", String(pid)], {
      env: { ...process.env, LC_ALL: "C" },
      stdout: "pipe",
      stderr: "ignore",
    });
    const timer = setTimeout(() => child.kill(), ASK_PS);
    const out = await new Response(child.stdout).text();
    clearTimeout(timer);
    return out.replaceAll(/\s+/g, " ").trim() || undefined;
  } catch {
    return undefined;
  }
}

/**
 * Claude Code writes `sessions/<pid>.json` for each session that runs, with the name it shows and the start of
 * its process (`procStart`). As observed: not a documented contract. A name is shown only for a process shown
 * to be the one that wrote it, because a pid is reused: it must run the program of Claude Code and have started
 * when the file says. A file that is not a plain small file (a pipe would block, a huge one would cost) is not
 * read.
 */
export async function sessionNameOf(
  pid: number,
  proof: {
    program: (pid: number) => string;
    started: (pid: number) => Promise<string | undefined>;
  } = {
    program: (one) => system.pathOf(one),
    started: startedAccordingToPs,
  },
): Promise<string | undefined> {
  try {
    const file = join(claudeFolder(), "sessions", `${pid}.json`);
    const info = lstatSync(file);
    if (!info.isFile() || info.size > SESSION_FILE_MAX) return undefined;
    if (!CLAUDE_CODE.processes.test(proof.program(pid))) return undefined;
    const { name, procStart } = JSON.parse(readFileSync(file, "utf8")) as {
      name?: unknown;
      procStart?: unknown;
    };
    if (typeof name !== "string" || !name.trim() || typeof procStart !== "string") return undefined;
    const started = await proof.started(pid);
    return started === procStart.replaceAll(/\s+/g, " ").trim() ? name.trim() : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Claude Code. The folder is `CLAUDE_CONFIG_DIR` when
 * set, else `~/.claude`. Its process is `claude`, or the versioned file of its own updater.
 */
export const CLAUDE_CODE: Agent = {
  name: "Claude Code",
  folder: claudeFolder,
  file: "settings.json",
  runsShOnWindows: true,
  shape: preToolUseShape,
  hooksOff: (settings) => (settings.disableAllHooks === true ? "disableAllHooks" : undefined),
  pidVariable: "CLAUDE_PID",
  sessionName: (pid) => sessionNameOf(pid),
  processes: /\/claude$|\/claude\/versions\/[^/]+$/,
  ask: askPreToolUse,
  answer: answerPreToolUse,
};
