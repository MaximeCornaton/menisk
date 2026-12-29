import type { RulesSource } from "../adapters/agents/agent.ts";
import { AGENTS, refusalsOfAgents } from "../adapters/agents/index.ts";
import { sessionFolders } from "../adapters/session-folders.ts";
import { type Refusal, speakingOf } from "../domain/person-rules.ts";
import type { SimpleCommand } from "../domain/shell-line.ts";

/** The rules of the person for one session: the one door to them, whoever asks. */
export interface RefusalsOn {
  /** The folders whose files are read, with those of the machine and of the person. */
  folders: readonly string[];
  /** The rules that may speak of a command, none when nothing keeps it from the queue. Its queued form is the same. */
  speakOf: (command: Pick<SimpleCommand, "stage" | "pipeline">) => readonly Refusal[];
  /** The files of rules that are there and were not read. */
  unread: () => readonly string[];
}

/**
 * For a session that stands in `folder`, undefined when the folder is lost, and in the folder each agent says it was
 * started in. The files are read at the first question, once.
 */
export function refusalsOn(
  folder: string | undefined,
  agents: readonly RulesSource[] = AGENTS,
  env: Record<string, string | undefined> = process.env,
): RefusalsOn {
  const started = agents.map(
    ({ projectVariable }) => (projectVariable && env[projectVariable]) || "",
  );
  const folders = sessionFolders([folder ?? "", ...started]);
  let read: ReturnType<typeof refusalsOfAgents> | undefined;
  const all = () => {
    read ??= refusalsOfAgents(folders, agents);
    return read;
  };
  let asked: ReturnType<typeof speakingOf> | undefined;
  return {
    folders,
    speakOf: (command) => {
      asked ??= speakingOf(all().rules);
      return asked(command);
    },
    unread: () => all().unread,
  };
}
