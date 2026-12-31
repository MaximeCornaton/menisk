import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { join } from "node:path";
import { isList, isObject, parseJson } from "../../domain/json.ts";
import { refusalsOf } from "../../domain/person-rules.ts";
import { system } from "../system.ts";
import { within } from "../within.ts";
import { type Agent, type AgentRefusals, rulesRead, type SessionFacts } from "./agent.ts";
import { answerPreToolUse, askPreToolUse } from "./pre-tool-use.ts";
import { preToolUseShape } from "./pre-tool-use-shape.ts";
import { filesIn, leftUnread, readRefusals, together } from "./refusal-files.ts";

const FOLDER_VARIABLE = "CLAUDE_CONFIG_DIR";

function claudeFolder(): string {
  return process.env[FOLDER_VARIABLE] || join(homedir(), ".claude");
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
async function started(pid: number): Promise<string | undefined> {
  const born = system.startOf(pid);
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
const SYSTEM_PROOF: Proof = { program: (one) => system.pathOf(one), started };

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

async function openSessionsOf(proof: Proof = SYSTEM_PROOF): Promise<SessionFacts[]> {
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

/** Where an administrator puts settings, by system; the last is Windows seen from WSL. */
const MANAGED = {
  folders: [
    "/Library/Application Support/ClaudeCode",
    "/etc/claude-code",
    "/mnt/c/Program Files/ClaudeCode",
  ],
  preferences: "/Library/Managed Preferences",
};
const PROFILE = "com.anthropic.claudecode.plist";
const SETTINGS = ["settings.json", "settings.local.json"];
/** A rule on the shell tool that names commands: one on the whole shell speaks of the queued form as well. */
const BASH_RULE = /^Bash\((.*)\)$/s;
/** The lists that keep a command from running without the person. */
const REFUSING = ["deny", "ask"];

/** A settings file: strict JSON, as Claude Code reads it. */
function settingsRefusals(text: string, file: string): AgentRefusals {
  const said: unknown = parseJson(text);
  const permissions = isObject(said) ? (said.permissions ?? {}) : undefined;
  if (!isObject(permissions)) throw new Error(`not settings: ${file}`);
  const written = REFUSING.flatMap((name) => {
    const list = permissions[name] ?? [];
    if (!isList(list)) throw new Error(`not a list of rules: ${file}`);
    return list;
  });
  const rules = written.flatMap((rule) => {
    const pattern = typeof rule === "string" ? BASH_RULE.exec(rule)?.[1] : undefined;
    return pattern === undefined ? [] : refusalsOf(pattern, file);
  });
  return { rules, unread: [] };
}

/** The system may know no name for the user, as in a container: the profile of all users is still looked for. */
function userName(): string {
  try {
    return userInfo().username;
  } catch {
    return "";
  }
}

/** The rules of the machine, of the person and of each folder. A profile of macOS is not read. */
export function claudeRefusals(
  folders: readonly string[],
  managed: typeof MANAGED = MANAGED,
): AgentRefusals {
  const settingsIn = (folder: string) => SETTINGS.map((name) => join(folder, name));
  const dropIns = managed.folders.map((folder) =>
    filesIn(join(folder, "managed-settings.d"), ".json"),
  );
  const files = new Set([
    join(claudeFolder(), "remote-settings.json"),
    ...settingsIn(claudeFolder()),
    ...folders.flatMap((folder) => settingsIn(join(folder, ".claude"))),
    ...managed.folders.map((folder) => join(folder, "managed-settings.json")),
    ...dropIns.flatMap(({ files }) => files),
  ]);
  return together([
    ...[...files].map((file) => readRefusals(file, settingsRefusals)),
    ...dropIns.map(({ unread }) => ({ rules: [], unread })),
    leftUnread([
      join(managed.preferences, PROFILE),
      join(managed.preferences, userName(), PROFILE),
    ]),
  ]);
}

/**
 * Claude Code. The folder is `CLAUDE_CONFIG_DIR` when
 * set, else `~/.claude`. Its process is `claude`, or the versioned file of its own updater.
 */
export const CLAUDE_CODE: Agent = {
  name: "Claude Code",
  shortName: "Claude Code",
  tried: true,
  folderVariable: FOLDER_VARIABLE,
  folder: claudeFolder,
  file: "settings.json",
  shape: preToolUseShape,
  hooksOff: (settings) => (settings.disableAllHooks === true ? "disableAllHooks" : undefined),
  permissionRules: rulesRead("Bash permission rules"),
  refusals: (folders) => claudeRefusals(folders),
  projectVariable: "CLAUDE_PROJECT_DIR",
  pidVariable: "CLAUDE_PID",
  sessions: () => openSessionsOf(),
  processes: /\/claude$|\/claude\/versions\/[^/]+$/,
  ask: askPreToolUse,
  answer: answerPreToolUse,
};
