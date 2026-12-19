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

/**
 * The processes below this one, a parent before its children. Each process is given once: a system that lets
 * a child and its parent share a clock tick may show a loop, which must not be followed for ever.
 */
export function descendantsOf(processes: readonly Process[], pid: number): Process[] {
  const children = Map.groupBy(processes, (process) => process.parent);
  const seen = new Set<number>([pid]);
  const below = (parent: number): Process[] =>
    (children.get(parent) ?? []).flatMap((child) => {
      if (seen.has(child.pid)) return [];
      seen.add(child.pid);
      return [child, ...below(child.pid)];
    });
  return below(pid);
}
