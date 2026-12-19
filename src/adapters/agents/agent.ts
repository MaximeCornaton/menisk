import { join } from "node:path";
import type { HookShape, Settings } from "../../domain/hook-file.ts";

/** What an agent asked, when it asked before a tool: no command when the tool is not a shell. */
export interface Question {
  command: string | undefined;
  cwd: string;
}

/**
 * A coding agent that runs a command before it uses a tool, and lets that command refuse it with a reason.
 * One file of this folder holds everything about one agent; nothing outside the folder names an agent.
 */
export interface Agent {
  name: string;
  /** Its folder, which exists once the agent has run. */
  folder: () => string;
  /**
   * Its hook line runs in a shell with `sh` syntax on Windows: only Claude Code says so (Git Bash). On Windows an
   * agent without it is not set up, since a line its shell cannot read would be an error on every command.
   */
  runsShOnWindows?: true;
  /** The file of the hooks, from `folder`; it may be in a folder that does not exist yet. */
  file: string;
  /** Where our hook goes in that file, and how it is written. */
  shape: HookShape;
  /** What the person must still do for the hook to run, when the agent asks for it. */
  afterInstall?: string;
  /** The file is Menisk's own (the agent reads every file of a folder): uninstall deletes it once it holds nothing else. */
  own?: true;
  /** How its hooks can be switched off in the file, if they can: the name of the setting that does it, when it is set. */
  hooksOff?: (settings: Settings) => string | undefined;
  /** The variable in which it gives its own pid to its commands, when it does. */
  pidVariable?: string;
  /**
   * The name its person gave the session of this pid, or the agent gave it, when the agent keeps one. Not a
   * documented contract of the agent: it tolerates every absence and never fails or waits. A name is given only
   * for a process shown to be the one that wrote it.
   */
  sessionName?: (pid: number) => Promise<string | undefined>;
  /** The program of its process, as the system names the file; from the documentation or the binary name. */
  processes: RegExp;
  /** Reads what the agent sends to the hook; undefined when this is not what this agent sends. */
  ask: (input: unknown) => Question | undefined;
  /** What the agent reads from the hook to refuse the command, with the reason it gives the model. */
  answer: (reason: string) => unknown;
}

export const hooksFile = (agent: Agent) => join(agent.folder(), agent.file);
