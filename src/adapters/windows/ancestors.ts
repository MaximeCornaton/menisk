import type { ProcessIdentity } from "../../domain/processes.ts";

/** What the system tells of a process: pure, so that the walk up the tree is tested on any system. */
export interface WindowsReads {
  startOf(pid: number): string | undefined;
  parentOf(pid: number): number | undefined;
}

const DEPTH = 32;
const NUMBER = /^\d+$/;

/**
 * The processes above `pid`, nearest first, each with its start. The list ends at one whose start cannot be read
 * (it is gone), or that started after its child (its pid was reused by another process).
 */
export function ancestorsOf(pid: number, reads: WindowsReads): ProcessIdentity[] {
  const found: ProcessIdentity[] = [];
  let child = reads.startOf(pid);
  for (let at = pid; found.length < DEPTH; ) {
    const parent = reads.parentOf(at);
    const born = parent && parent > 0 ? reads.startOf(parent) : undefined;
    if (parent === undefined || born === undefined || child === undefined) break;
    // A parent starts before its child: one that started after it is another process, given the same pid.
    if (NUMBER.test(born) && NUMBER.test(child) && BigInt(born) > BigInt(child)) break;
    found.push({ pid: parent, born });
    [at, child] = [parent, born];
  }
  return found;
}
