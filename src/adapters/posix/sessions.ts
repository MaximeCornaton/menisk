import type { Container } from "../../domain/container.ts";
import type { Held } from "../ladder.ts";
import { Roster } from "../roster.ts";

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

/** The moment a process started, from what `startOf` says: the ticks or microseconds after the last colon. */
function startedAt(reads: SessionReads, pid: number): number | undefined {
  const start = reads.startOf(pid)?.split(":").at(-1);
  return start === undefined ? undefined : Number(start);
}

/**
 * Every process of a job, its leader included. A process belongs to it when it is in its session, or when
 * its parent belongs to it and it started after that parent: a child that called `setsid` while its parent
 * is still here (a browser started by a test runner) is part of the job, a daemon that left by a double fork,
 * whose parent ended, is not. The number of a session that has ended is given again to another process,
 * which never makes it a leader of this one: a leader that started at another time says the session is
 * gone. Throws `NoAnswer` when it cannot tell.
 */
export function insideOf(reads: SessionReads, { id, born }: Container): Inside[] {
  const leader = reads.startOf(id);
  if (leader !== undefined && leader !== born) return [];
  const places = new Map<number, Place>();
  for (const pid of reads.pids()) {
    const place = reads.placeOf(pid);
    if (place) places.set(pid, place);
  }
  const inside = new Map<number, Inside>();
  for (const [pid, place] of places) {
    if (place.session === id) inside.set(pid, { pid, group: place.group });
  }
  for (let grown = true; grown; ) {
    grown = false;
    for (const [pid, place] of places) {
      if (inside.has(pid) || !inside.has(place.parent)) continue;
      const child = startedAt(reads, pid);
      const parent = startedAt(reads, place.parent);
      if (child === undefined || parent === undefined || child < parent) continue;
      inside.set(pid, { pid, group: place.group });
      grown = true;
    }
  }
  return [...inside.values()];
}

/** The pids of its members, without its leader: the guard only watches. */
export function membersOf(reads: SessionReads, container: Container): number[] {
  return insideOf(reads, container)
    .filter(({ pid }) => pid !== container.id)
    .map(({ pid }) => pid);
}

/**
 * What a job holds, for the ladder of its stop: the processes noted by pid and start (`Roster`) whatever
 * happens to their parents, with their group read again at each look, never kept: a group number read
 * earlier is not signalled. A process that left on purpose (a double fork, whose parent ended) is not one.
 *
 * `own` is the process that stops its own session, the guard: it is not counted, and its group is the
 * last one forced, since forcing it ends the guard itself.
 */
export function heldIn(reads: SessionReads, container: Container, own?: number): Held {
  const roster = new Roster((pid) => reads.startOf(pid));
  const look = (): Inside[] =>
    roster.note(insideOf(reads, container).map(({ pid }) => pid)).flatMap((pid) => {
      const place = reads.placeOf(pid);
      return place ? [{ pid, group: place.group }] : [];
    });
  const left = () => look().filter(({ pid }) => pid !== own);
  return {
    left: () => left().length,
    // As without a wrapper: the group of the command, and no other.
    reach: (signal) => signalGroups([container.id], signal),
    signal: (name) => {
      if (name === "SIGTERM") return signalGroups(distinct(look()), name);
      const ownGroup = look().find(({ pid }) => pid === own)?.group;
      signalGroups(
        distinct(left()).filter((group) => group !== ownGroup),
        name,
      );
      if (ownGroup !== undefined && left().length !== 0) signalGroups([ownGroup], name);
    },
  };
}

/** The group of the command alone, for when the system does not list the processes. */
export function heldByGroup(group: number): Held {
  const exists = () => {
    try {
      process.kill(-group, 0);
      return true;
    } catch (error) {
      return error instanceof Error && "code" in error && error.code === "EPERM";
    }
  };
  return {
    left: () => (exists() ? 1 : 0),
    reach: (signal) => signalGroups([group], signal),
    signal: (name) => signalGroups([group], name),
  };
}

function distinct(inside: Inside[]): number[] {
  return [...new Set(inside.map(({ group }) => group))];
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
