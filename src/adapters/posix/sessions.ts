import type { Container } from "../../domain/container.ts";
import { NoAnswer } from "../no-answer.ts";

const RECHECK = 100;

/** Where a process stands: its session and its process group. */
export interface Place {
  session: number;
  group: number;
}

/** What a system reads of its processes for the sessions to be told. */
export interface SessionReads {
  /** Throws `NoAnswer` when the system does not list them. */
  pids(): readonly number[];
  /** Undefined for a process that has ended. */
  startOf(pid: number): string | undefined;
  /** Undefined for a process that has ended; throws `NoAnswer` when it lives and the system does not tell. */
  placeOf(pid: number): Place | undefined;
}

export interface Inside {
  pid: number;
  group: number;
}

/**
 * Every process of a session, its leader included: those whose session is this one. The number of a
 * session that has ended is given again to another process, which never makes it a leader of this one:
 * a leader that started at another time says the session is gone. Throws `NoAnswer` when it cannot tell.
 */
export function insideOf(reads: SessionReads, { id, born }: Container): Inside[] {
  const leader = reads.startOf(id);
  if (leader !== undefined && leader !== born) return [];
  return reads.pids().flatMap((pid) => {
    const place = reads.placeOf(pid);
    return place?.session === id ? [{ pid, group: place.group }] : [];
  });
}

/** The pids of its members, without its leader: the guard only watches. */
export function membersOf(reads: SessionReads, container: Container): number[] {
  return insideOf(reads, container)
    .filter(({ pid }) => pid !== container.id)
    .map(({ pid }) => pid);
}

/**
 * The groups of a session, to be told a signal. Where the system does not tell, the group of its leader,
 * where its command starts: the session is alive, since this is asked of the process that watches it.
 */
export function groupsOf(reads: SessionReads, container: Container): number[] {
  return distinct(insideOrUnknown(reads, container), container);
}

function distinct(inside: Inside[] | undefined, { id }: Container): number[] {
  return inside === undefined ? [id] : [...new Set(inside.map(({ group }) => group))];
}

function insideOrUnknown(reads: SessionReads, container: Container): Inside[] | undefined {
  try {
    return insideOf(reads, container);
  } catch (error) {
    if (error instanceof NoAnswer) return undefined;
    throw error;
  }
}

/**
 * Asks every group of a session to end, waits `grace` ms, forces what is left. Nothing is stopped by the
 * pid of a process: a group is a number that lives while a member does. A process that leaves the
 * session on purpose (`setsid`) is not one.
 *
 * `own` is the process that stops its own session, the guard: it is spared until nothing else is left, and
 * its group is the last one forced, since forcing it ends the guard itself.
 */
export async function endSession(
  reads: SessionReads,
  container: Container,
  grace: number,
  own?: number,
): Promise<void> {
  const read = () => insideOrUnknown(reads, container);
  const left = () => read()?.filter(({ pid }) => pid !== own);

  signalGroups(groupsOf(reads, container), "SIGTERM");
  const deadline = Date.now() + grace;
  while (Date.now() < deadline && left()?.length !== 0) await Bun.sleep(RECHECK);

  const ownGroup = read()?.find(({ pid }) => pid === own)?.group;
  signalGroups(
    distinct(left(), container).filter((group) => group !== ownGroup),
    "SIGKILL",
  );
  if (ownGroup !== undefined && left()?.length !== 0) signalGroups([ownGroup], "SIGKILL");
}

/** Gives a signal to each group. A group that has ended, or that another user owns (a command behind sudo), is not an error. */
export function signalGroups(groups: readonly number[], name: NodeJS.Signals): void {
  for (const group of groups) {
    try {
      process.kill(-group, name);
    } catch (error) {
      const code = error instanceof Error && "code" in error ? error.code : undefined;
      if (code !== "ESRCH" && code !== "EPERM") throw error;
    }
  }
}
