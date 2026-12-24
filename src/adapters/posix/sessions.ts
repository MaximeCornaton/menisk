import type { Container } from "../../domain/container.ts";
import { heldBy, type ProcessIdentity, Roster } from "../../domain/processes.ts";
import { NO_RECORD, StopLog, type StopRecord } from "../../domain/stop-record.ts";
import { NoAnswer } from "../no-answer.ts";
import { type Send, type Steps, signalTo } from "../stop.ts";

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
 * one: a leader that started at another time says the session is gone. A stop gives its `roster`: what its earlier
 * looks found and still lives are roots too. The groups are those of this look, never kept: a group number read
 * earlier is not signalled. Throws `NoAnswer` when it cannot tell.
 */
export function insideOf(reads: SessionReads, { id, born }: Container, roster?: Roster): Inside[] {
  const leader = reads.startOf(id);
  const isGone = leader !== undefined && leader !== born;
  const places = new Map<number, Place>();
  for (const pid of reads.pids()) {
    const place = reads.placeOf(pid);
    if (place) places.set(pid, place);
  }
  const roots = isGone
    ? []
    : [...places].filter(([, place]) => place.session === id).map(([pid]) => pid);
  const processes = [...places].map(([pid, place]) => ({ pid, parent: place.parent }));
  const held = roster
    ? roster.look(() => processes, roots, reads.startOf)
    : heldBy(processes, roots, reads.startOf);
  return held.flatMap((pid) => {
    const place = places.get(pid);
    return place ? [{ pid, group: place.group }] : [];
  });
}

/** The pids of its members, without its leader: the guard only watches. A stop gives its `roster` (see `insideOf`). */
export function membersOf(reads: SessionReads, container: Container, roster?: Roster): number[] {
  return insideOf(reads, container, roster)
    .filter(({ pid }) => pid !== container.id)
    .map(({ pid }) => pid);
}

function distinct(inside: readonly Inside[]): number[] {
  return [...new Set(inside.map(({ group }) => group))];
}

/** What a stop of a container adds to the one stop. */
export interface SessionStop {
  /** The process that stops its own session, the guard: it is spared until nothing else is left. */
  own?: number;
  roster?: Roster;
  record?: StopRecord;
  /** What the stop looks at when the processes cannot be listed; without it, the failure is the caller's. */
  unlisted?: (error: NoAnswer) => readonly Inside[];
}

/**
 * How a job in a container is looked at and signalled by the stop. The groups are read just before each signal,
 * from members whose pid and start were checked. A process that left on purpose (a double fork, whose parent
 * ended) is not one. The group of `own` is forced only at a look with nothing outside it: forcing it ends the guard,
 * which has to see the rest gone first.
 */
export function sessionSteps(
  reads: SessionReads,
  container: Container,
  send: Send,
  { own, roster = new Roster(), record = NO_RECORD, unlisted }: SessionStop = {},
): Steps<Inside> {
  const log = new StopLog(record, roster);
  const look = () => {
    try {
      return insideOf(reads, container, roster);
    } catch (error) {
      if (!(error instanceof NoAnswer) || !unlisted) throw error;
      return unlisted(error);
    }
  };
  return {
    look,
    keep: (stop) => log.keep(stop),
    left: (held) => held.some(({ pid }) => pid !== own),
    ask: (held) => signalGroups(send, distinct(held), "SIGTERM"),
    force: (held) => {
      const ownGroup = held.find(({ pid }) => pid === own)?.group;
      const others = distinct(held).filter((group) => group !== ownGroup);
      signalGroups(send, others.length > 0 ? others : distinct(held), "SIGKILL");
    },
  };
}

/**
 * The leader of the session, which leads the group of the command, while that group lives: all that a stop can
 * find when the processes cannot be listed. A group answers while one of its processes is not reaped, so one that
 * has ended whole may still be found here: the stop waits for it no longer than `FORCE_LANDS_WITHIN` after its KILL.
 */
export function leaderOnly({ id }: Container): Inside[] {
  return signalTo(-id, 0) ? [{ pid: id, group: id }] : [];
}

/** Gives a signal to each group. */
export function signalGroups(send: Send, groups: readonly number[], name: NodeJS.Signals): void {
  for (const group of groups) send(-group, name);
}

/**
 * Asks the groups of these processes to end, or forces them: one step of the stop of a job that nobody watches. The
 * processes are the ones its record holds, each checked by pid and start just before: no process is looked for here.
 */
export function endGroups(
  reads: SessionReads,
  claimed: readonly ProcessIdentity[],
  force: boolean,
  send: Send = signalTo,
): void {
  const inside = claimed.flatMap(({ pid, born }) => {
    const place = reads.startOf(pid) === born ? reads.placeOf(pid) : undefined;
    return place ? [{ pid, group: place.group }] : [];
  });
  signalGroups(send, distinct(inside), force ? "SIGKILL" : "SIGTERM");
}
