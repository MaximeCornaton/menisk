import type { Container } from "../../domain/container.ts";
import { heldBy, Roster } from "../../domain/processes.ts";

const RECHECK = 100;

/** Where a process stands: its session, its process group and its parent. */
export interface Place {
  session: number;
  group: number;
  parent: number;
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
 * Every process of a job, its leader included: the processes of its session are its roots (see `heldBy`). The
 * number of a session that has ended is given again to another process, which never makes it a leader of this
 * one: a leader that started at another time says the session is gone. Throws `NoAnswer` when it cannot tell.
 */
export function insideOf(reads: SessionReads, { id, born }: Container): Inside[] {
  const leader = reads.startOf(id);
  if (leader !== undefined && leader !== born) return [];
  const places = new Map<number, Place>();
  for (const pid of reads.pids()) {
    const place = reads.placeOf(pid);
    if (place) places.set(pid, place);
  }
  const roots = [...places].filter(([, place]) => place.session === id).map(([pid]) => pid);
  const processes = [...places].map(([pid, place]) => ({ pid, parent: place.parent }));
  return heldBy(processes, roots, reads.startOf).flatMap((pid) => {
    const place = places.get(pid);
    return place ? [{ pid, group: place.group }] : [];
  });
}

/** The pids of its members, without its leader: the guard only watches. */
export function membersOf(reads: SessionReads, container: Container): number[] {
  return insideOf(reads, container)
    .filter(({ pid }) => pid !== container.id)
    .map(({ pid }) => pid);
}

/**
 * What a job holds now and what an earlier look of the stop found (see `Roster`). Their group is read again at
 * each look, never kept: a group number read earlier is not signalled. Throws `NoAnswer` when it cannot tell.
 */
export function lookAt(reads: SessionReads, container: Container, roster: Roster): Inside[] {
  const found = insideOf(reads, container);
  const groups = new Map(found.map(({ pid, group }) => [pid, group]));
  const here: Inside[] = [];
  for (const pid of roster.look(
    found.map(({ pid }) => pid),
    reads.startOf,
  )) {
    const group = groups.get(pid) ?? reads.placeOf(pid)?.group;
    if (group === undefined) roster.forget(pid);
    else here.push({ pid, group });
  }
  return here;
}

function distinct(inside: Inside[]): number[] {
  return [...new Set(inside.map(({ group }) => group))];
}

/**
 * Asks every group of a job to end, waits `grace` ms, forces what is left. The groups are read just before
 * each signal, from members whose pid and start were checked. A process that left on purpose (a double fork, whose parent
 * ended) is not one.
 *
 * `own` is the process that stops its own session, the guard: it is spared until nothing else is left, and
 * its group is the last one forced, since forcing it ends the guard itself.
 */
export async function endSession(
  reads: SessionReads,
  container: Container,
  grace: number,
  own?: number,
  roster = new Roster(),
): Promise<void> {
  const look = () => lookAt(reads, container, roster);
  const left = () => look().filter(({ pid }) => pid !== own);

  signalGroups(distinct(look()), "SIGTERM");
  const deadline = Date.now() + grace;
  while (Date.now() < deadline && left().length !== 0) await Bun.sleep(RECHECK);

  const ownGroup = look().find(({ pid }) => pid === own)?.group;
  signalGroups(
    distinct(left()).filter((group) => group !== ownGroup),
    "SIGKILL",
  );
  if (ownGroup !== undefined && left().length !== 0) signalGroups([ownGroup], "SIGKILL");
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

/** Asks every group of a job to end now, or forces them: one step of the stop of a job that nobody watches. */
export function endGroups(reads: SessionReads, container: Container, force: boolean): void {
  signalGroups(distinct(insideOf(reads, container)), force ? "SIGKILL" : "SIGTERM");
}
