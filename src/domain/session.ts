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
  const byPid = new Map(processes.map((live) => [live.pid, live]));
  for (let live = byPid.get(parent); live; live = byPid.get(live.parent)) {
    if (isAgent(live.path)) return live.pid;
    byPid.delete(live.pid);
  }
  return parent;
}
