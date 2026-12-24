import { join } from "node:path";
import type { HookShape, Settings } from "../../domain/hook-file.ts";
import { BRANCH, SOURCE } from "../../domain/project.ts";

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

/**
 * A coding agent that runs a command before it uses a tool, and lets that command refuse it with a reason.
 * One file of this folder holds everything about one agent; nothing outside the folder names an agent.
 */
export interface Agent {
  name: string;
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

/** The one setting that switches the hooks off, under the name Claude Code and Copilot CLI give it. */
export const offByDisableAllHooks = (settings: Settings) =>
  settings.disableAllHooks === true ? "disableAllHooks" : undefined;

const PERMISSION_RULES = `${SOURCE}/blob/${BRANCH}/docs/usage.md#permission-rules`;

/**
 * For an agent whose documentation says its permission rules read a command from its start, which is now
 * `menisk run`: what the person is told of those rules, named as the agent names them.
 */
export const rulesLeftBehind = (rules: string) =>
  `Your ${rules} do not match a command behind menisk run, those that refuse or ask included: add one for each (${PERMISSION_RULES}).`;

/** For an agent whose documentation only suggests how its permission rules read such a command. */
export const rulesToCheck = (agent: string) =>
  `Check your permission rules: those of ${agent} most likely do not match a command behind menisk run (${PERMISSION_RULES}).`;

export const hooksFile = (agent: Agent) => join(agent.folder(), agent.file);
