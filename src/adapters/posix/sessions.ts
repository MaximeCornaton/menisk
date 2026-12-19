import type { SessionContainer } from "../../domain/container.ts";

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
export function insideOf(reads: SessionReads, { id, born }: SessionContainer): Inside[] {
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
export function membersOf(reads: SessionReads, container: SessionContainer): number[] {
  return insideOf(reads, container)
    .filter(({ pid }) => pid !== container.id)
    .map(({ pid }) => pid);
}

/**
 * What a job held, remembered from one look to the next. The first signal may end a shell, and what the shell
 * started is then found through its parent no more: those seen stay members while they are the process that
 * was seen (same start). Their group is read again at each look, never kept: a group number read earlier is
 * not signalled.
 */
export class Roster {
  readonly #seen = new Map<number, string>();

  /** Throws `NoAnswer` when it cannot tell. */
  look(reads: SessionReads, container: SessionContainer): Inside[] {
    for (const { pid } of insideOf(reads, container)) {
      const start = reads.startOf(pid);
      if (!this.#seen.has(pid) && start !== undefined) this.#seen.set(pid, start);
    }
    const here: Inside[] = [];
    for (const [pid, start] of this.#seen) {
      const place = reads.startOf(pid) === start ? reads.placeOf(pid) : undefined;
      if (place) here.push({ pid, group: place.group });
      else this.#seen.delete(pid);
    }
    return here;
  }

  /** The groups of a job, to be told a signal. Throws `NoAnswer` when it cannot tell. */
  groups(reads: SessionReads, container: SessionContainer): number[] {
    return distinct(this.look(reads, container));
  }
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
  container: SessionContainer,
  grace: number,
  own?: number,
  roster = new Roster(),
): Promise<void> {
  const left = () => roster.look(reads, container).filter(({ pid }) => pid !== own);

  signalGroups(roster.groups(reads, container), "SIGTERM");
  const deadline = Date.now() + grace;
  while (Date.now() < deadline && left().length !== 0) await Bun.sleep(RECHECK);

  const ownGroup = roster.look(reads, container).find(({ pid }) => pid === own)?.group;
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
export function endGroups(reads: SessionReads, container: SessionContainer, force: boolean): void {
  signalGroups(distinct(insideOf(reads, container)), force ? "SIGKILL" : "SIGTERM");
}
