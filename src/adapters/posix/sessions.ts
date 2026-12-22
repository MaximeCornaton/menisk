import type { Container } from "../../domain/container.ts";
import { heldBy, Roster } from "../../domain/processes.ts";
import { NoAnswer } from "../no-answer.ts";
import { type Steps, signalTo } from "../stop.ts";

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

/** Gives a signal to a process, or to the group of a negative number: how a session is stopped. */
export type Send = (pid: number, name: NodeJS.Signals) => void;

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
  for (const { pid } of roster.look(
    found.map(({ pid }) => pid),
    reads.startOf,
  )) {
    const group = groups.get(pid) ?? reads.placeOf(pid)?.group;
    if (group === undefined) roster.forget(pid);
    else here.push({ pid, group });
  }
  return here;
}

function distinct(inside: readonly Inside[]): number[] {
  return [...new Set(inside.map(({ group }) => group))];
}

/** What a stop of a container adds to the one stop. */
export interface SessionStop {
  /** The process that stops its own session, the guard: it is spared until nothing else is left. */
  own?: number;
  roster?: Roster;
  /** What the stop looks at when the processes cannot be listed; without it, the failure is the caller's. */
  unlisted?: (error: NoAnswer) => readonly Inside[];
}

/**
 * How a job in a container is looked at and signalled by the stop. The groups are read just before each signal,
 * from members whose pid and start were checked. A process that left on purpose (a double fork, whose parent
 * ended) is not one. The group of `own` is the last one forced, since forcing it ends the guard itself.
 */
export function sessionSteps(
  reads: SessionReads,
  container: Container,
  send: Send,
  { own, roster = new Roster(), unlisted }: SessionStop = {},
): Steps<Inside> {
  const look = () => {
    try {
      return lookAt(reads, container, roster);
    } catch (error) {
      if (!(error instanceof NoAnswer) || !unlisted) throw error;
      return unlisted(error);
    }
  };
  const left = (held: readonly Inside[]) => held.some(({ pid }) => pid !== own);
  return {
    look,
    left,
    ask: (held) => signalGroups(send, distinct(held), "SIGTERM"),
    force: (held) => {
      const ownGroup = held.find(({ pid }) => pid === own)?.group;
      signalGroups(
        send,
        distinct(held).filter((group) => group !== ownGroup),
        "SIGKILL",
      );
      if (ownGroup !== undefined && left(look())) signalGroups(send, [ownGroup], "SIGKILL");
    },
  };
}

/**
 * The leader of the session, which leads the group of the command, while that group lives: all that a stop can
 * find when the processes cannot be listed.
 */
export function leaderOnly({ id }: Container): Inside[] {
  return signalTo(-id, 0) ? [{ pid: id, group: id }] : [];
}

/** Gives a signal to each group. */
export function signalGroups(send: Send, groups: readonly number[], name: NodeJS.Signals): void {
  for (const group of groups) send(-group, name);
}

/** Asks every group of a job to end now, or forces them: one step of the stop of a job that nobody watches. */
export function endGroups(reads: SessionReads, container: Container, force: boolean): void {
  signalGroups(signalTo, distinct(insideOf(reads, container)), force ? "SIGKILL" : "SIGTERM");
}
