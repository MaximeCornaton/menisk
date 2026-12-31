import { join } from "node:path";
import type { HookShape, Settings } from "../../domain/hook-file.ts";
import type { Refusal } from "../../domain/person-rules.ts";
import { guideAt } from "../../domain/project.ts";
import { QUEUE_COMMAND } from "../../domain/queued-form.ts";

/** What an agent asked, when it asked before a tool: no command when the tool is not a shell. */
export interface Question {
  command: string | undefined;
  cwd: string;
}

/** What an agent says of one of its sessions, for the process that wrote it. Every part may be missing. */
export interface SessionFacts {
  pid: number;
  /** What the person or the agent called it. */
  name?: string;
  /** What it is doing: `working`, or `waits` for the person. Absent when it says nothing, or something not known. */
  state?: { is: "working" | "waits"; since: number };
}

/** The deny and ask rules on shell commands that an agent holds, and the files of them that were not read. */
export interface AgentRefusals {
  rules: Refusal[];
  unread: string[];
}

/** What of an agent says the rules of the person: all that the one door to them asks of it. */
export type RulesSource = Pick<Agent, "refusals" | "projectVariable">;

/**
 * A coding agent that runs a command before it uses a tool, and lets that command refuse it with a reason.
 * One file of this folder holds everything about one agent; nothing outside the folder names an agent.
 */
export interface Agent {
  name: string;
  /** What a drawing with little room calls it. */
  shortName: string;
  /** Menisk was run inside it. The others are written from their documentation. */
  tried?: true;
  /** The variable of the environment that says where it keeps its folder, instead of the home. */
  folderVariable: string;
  /** Its folder, which exists once the agent has run. */
  folder: () => string;
  /** The file of the hooks, from `folder`; it may be in a folder that does not exist yet. */
  file: string;
  /** Where our hook goes in that file, and how it is written. */
  shape: HookShape;
  /** What is left for the person to do once the hook is written: said when it is added or updated. */
  onceWritten?: string;
  /** What holds of its permission rules as long as the hook is there: said at every install. */
  permissionRules: string;
  /** Its rules in every place it may read them from, for a session that stands in these folders. */
  refusals: (folders: readonly string[]) => AgentRefusals;
  /** The variable in which it tells its hooks and commands the folder its session was started in, when it does. */
  projectVariable?: string;
  /** The file is Menisk's own (the agent reads every file of a folder): uninstall deletes it once it holds nothing else. */
  own?: true;
  /** How its hooks can be switched off in the file, if they can: the name of the setting that does it, when it is set. */
  hooksOff?: (settings: Settings) => string | undefined;
  /** The variable in which it gives its own pid to its commands, when it does. */
  pidVariable?: string;
  /** The sessions it says are open and whose process is shown to be the one that wrote them. Never fails or waits. */
  sessions?: () => Promise<SessionFacts[]>;
  /** The program of its process, as the system names the file; from the documentation or the binary name. */
  processes: RegExp;
  /** Reads what the agent sends to the hook; undefined when this is not what this agent sends. */
  ask: (input: unknown) => Question | undefined;
  /** What the agent reads from the hook to refuse the command, with the reason it gives the model. */
  answer: (reason: string) => unknown;
}

const PERMISSION_RULES = guideAt("permission-rules");

/**
 * For an agent whose rules are read from its files: a command that a deny or ask rule may speak of is left out of the
 * queue, so only its allow rules need a second form.
 */
export const rulesRead = (rules: string) =>
  `Your ${rules} do not match a command behind ${QUEUE_COMMAND}. The hook does not queue a command that a deny or ask rule of your files may speak of; an allow rule needs a second form (${PERMISSION_RULES}).`;

/** The one wording of rules that are not read: what holds them is named by the caller, in its own form. */
export const notRead = <What>(what: What) =>
  [
    "Menisk does not read ",
    what,
    ": a queued command goes around what refuses or asks there",
  ] as const;

/** For an agent whose rules Menisk does not read. */
export const rulesUnread = (rules: string) =>
  `${notRead(`your ${rules}`).join("")} (${PERMISSION_RULES}).`;

export const hooksFile = (agent: Agent) => join(agent.folder(), agent.file);
