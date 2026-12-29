import type { RulesSource } from "../adapters/agents/agent.ts";
import { AGENTS, refusalsOfAgents } from "../adapters/agents/index.ts";
import { sessionFolders } from "../adapters/session-folders.ts";
import { type Asked, type Refusal, speakingOf } from "../domain/person-rules.ts";

/** The rules of the person for one session: the one door to them, whoever asks. */
export interface RefusalsOn {
  /** The folders whose files are read, with those of the machine and of the person. */
  folders: readonly string[];
  /** A rule that may speak of a command, undefined when nothing keeps it from the queue. */
  speakOf: (asked: Asked) => Refusal | undefined;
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
  const all = () => (read ??= refusalsOfAgents(folders, agents));
  let speaking: ReturnType<typeof speakingOf> | undefined;
  return {
    folders,
    speakOf: (asked) => {
      speaking ??= speakingOf(all().rules);
      return speaking(asked);
    },
    unread: () => all().unread,
  };
}
