export interface NamedProcess {
  pid: number;
  parent: number;
  /** The file of its program, empty when the system does not tell. */
  path: string;
}

/** The process of the coding agent a command comes from, or the parent of the command outside of one. */
export function sessionOf(
  processes: readonly NamedProcess[],
  parent: number,
  isAgent: (path: string) => boolean,
): number {
  const byPid = new Map(processes.map((process) => [process.pid, process]));
  for (let process = byPid.get(parent); process; process = byPid.get(process.parent)) {
    if (isAgent(process.path)) return process.pid;
    byPid.delete(process.pid);
  }
  return parent;
}
