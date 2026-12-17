/** Names one process for ever: a pid alone is given again to another one. */
export interface ProcessIdentity {
  pid: number;
  /** When it started. */
  born: string;
}

export interface Process {
  pid: number;
  parent: number;
}

/** The processes below this one, a parent before its children. */
export function descendantsOf(processes: readonly Process[], pid: number): Process[] {
  const children = Map.groupBy(processes, (process) => process.parent);
  const below = (parent: number): Process[] =>
    (children.get(parent) ?? []).flatMap((child) => [child, ...below(child.pid)]);
  return below(pid);
}
