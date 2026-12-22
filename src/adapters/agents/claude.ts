import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { isObject, parseJson } from "../../domain/json.ts";
import type { ProcessLook } from "../../domain/system.ts";
import { system } from "../system.ts";
import { within } from "../within.ts";
import type { Agent, SessionFacts } from "./agent.ts";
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
    const out = await within(ASK_PS, new Response(child.stdout).text());
    if (out === undefined) {
      child.kill();
      return undefined;
    }
    return out.replaceAll(/\s+/g, " ").trim() || undefined;
  } catch {
    return undefined;
  }
}

/**
 * What `ps` said of a process that lives, by pid and the start the system itself gave it: that pair names one
 * process for ever, so the answer never changes, and a screen that looks every second asks `ps` once.
 */
const askedBefore = new Map<string, string>();
async function started(look: ProcessLook, pid: number): Promise<string | undefined> {
  const born = look.startOf(pid);
  if (born === undefined) return undefined;
  const key = `${pid}@${born}`;
  const known = askedBefore.get(key);
  if (known !== undefined) return known;
  const asked = await startedAccordingToPs(pid);
  if (asked !== undefined) askedBefore.set(key, asked);
  return asked;
}

interface Proof {
  program: (pid: number) => string;
  started: (pid: number) => Promise<string | undefined>;
}
/** What the system says of the processes of one look: the sessions of a look are all asked of the same one. */
const proofOf = (look: ProcessLook): Proof => ({
  program: (one) => look.pathOf(one),
  started: (one) => started(look, one),
});

/** The only values of `status` that were seen in the files; an unknown one says nothing. */
const STATE = new Map<string, "working" | "waits">([["busy", "working"]]);

/**
 * Claude Code writes `sessions/<pid>.json` for each session that runs, with the name it shows, where it works,
 * what it is doing and the start of its process (`procStart`). As observed: not a documented contract. What
 * it says is taken only for a process shown to be the one that wrote it, because a pid is reused: it must run
 * the program of Claude Code and have started when the file says. A file that is not a plain small file (a pipe
 * would block, a huge one would cost) is not read.
 */
export async function sessionFacts(pid: number, proof: Proof): Promise<SessionFacts | undefined> {
  try {
    const file = join(claudeFolder(), "sessions", `${pid}.json`);
    const info = lstatSync(file);
    if (!info.isFile() || info.size > SESSION_FILE_MAX) return undefined;
    if (!CLAUDE_CODE.processes.test(proof.program(pid))) return undefined;
    const said: unknown = parseJson(readFileSync(file, "utf8"));
    if (!isObject(said) || typeof said.procStart !== "string") return undefined;
    const born = await proof.started(pid);
    if (born !== said.procStart.replaceAll(/\s+/g, " ").trim()) return undefined;
    const is = typeof said.status === "string" ? STATE.get(said.status) : undefined;
    const name = typeof said.name === "string" ? said.name.trim() : "";
    return {
      pid,
      ...(name ? { name } : {}),
      ...(is && typeof said.statusUpdatedAt === "number"
        ? { state: { is, since: said.statusUpdatedAt } }
        : {}),
    };
  } catch {
    return undefined;
  }
}

/** At most this many session files are looked at: a folder of strangers costs the same as one of ours. */
const MOST_SESSIONS = 200;

export async function openSessionsOf(
  proof: Proof = proofOf(system.look()),
): Promise<SessionFacts[]> {
  try {
    const pids = readdirSync(join(claudeFolder(), "sessions"))
      .flatMap((file) => (/^\d+\.json$/.test(file) ? [Number.parseInt(file, 10)] : []))
      .slice(0, MOST_SESSIONS);
    const read = await Promise.all(pids.map((pid) => sessionFacts(pid, proof)));
    return read.filter((one): one is SessionFacts => one !== undefined);
  } catch {
    return [];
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
  shape: preToolUseShape,
  hooksOff: (settings) => (settings.disableAllHooks === true ? "disableAllHooks" : undefined),
  pidVariable: "CLAUDE_PID",
  sessions: () => openSessionsOf(),
  processes: /\/claude$|\/claude\/versions\/[^/]+$/,
  ask: askPreToolUse,
  answer: answerPreToolUse,
};
