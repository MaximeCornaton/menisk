export interface NamedProcess {
  pid: number;
  parent: number;
  /** The file of its program, empty when the system does not tell. */
  path: string;
}

/** The nearest process of a coding agent at or above `parent`, undefined when the command is not one of an agent's. */
export function agentAbove(
  processes: readonly NamedProcess[],
  parent: number,
  isAgent: (path: string) => boolean,
): number | undefined {
  const byPid = new Map(processes.map((process) => [process.pid, process]));
  for (let process = byPid.get(parent); process; process = byPid.get(process.parent)) {
    if (isAgent(process.path)) return process.pid;
    byPid.delete(process.pid);
  }
  return undefined;
}

/** The process of the coding agent a command comes from, or the parent of the command outside of one. */
export const sessionOf = (
  processes: readonly NamedProcess[],
  parent: number,
  isAgent: (path: string) => boolean,
): number => agentAbove(processes, parent, isAgent) ?? parent;
