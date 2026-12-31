import type { Container } from "../../domain/container.ts";
import { heldBy, Roster } from "../../domain/processes.ts";
import { StopLog, type StopRecord } from "../../domain/stop-record.ts";
import { NoAnswer } from "../no-answer.ts";
import { type Send, SIGNAL_OF, type Steps, signalTo } from "../stop.ts";

/** Where a process stands: its session, its process group and its parent, when the system tells the parent. */
export interface Place {
  session: number;
  group: number;
  parent: number | undefined;
}

/** What a system reads of its processes for the sessions to be told. */
export interface SessionReads {
  /** Throws `NoAnswer` when the system does not list them. */
  pids(): readonly number[];
  /** Undefined for a process that has ended. */
  startOf(pid: number): string | undefined;
  /** Undefined for a process that has ended; throws `NoAnswer` when it lives and the system does not tell. */
  placeOf(pid: number): Place | undefined;
  /** Whether a start, as `startOf` gave it, is of the present boot of the machine, or of the container. Throws `NoAnswer` when it does not tell. */
  ofThisBoot(born: string): boolean;
}

/** A process of a container, as a stop signals it: by its group, or alone when the system does not tell it. */
interface Inside {
  pid: number;
  group: number | undefined;
}

/**
 * Every process of a job, its leader included: the processes of its session are its roots (see `heldBy`). The
 * number of a session that has ended is given again to another process, which never makes it a leader of this
 * one: a leader that started at another time says the session is gone. So does another boot of the machine, when
 * no process has the number of the leader: nothing outlives a boot. The boot is asked only when a process has that
 * session number, the one time it changes the answer: a system that refuses it still tells that nothing is left. A
 * stop gives its `roster`: what its earlier looks found and still lives are roots too. The groups are those of this
 * look, never kept: a group number read earlier is not signalled. Throws `NoAnswer` when it cannot tell.
 */
export function insideOf(reads: SessionReads, { id, born }: Container, roster?: Roster): Inside[] {
  const leader = reads.startOf(id);
  const places = new Map<number, Place>();
  for (const pid of reads.pids()) {
    const place = reads.placeOf(pid);
    if (place) places.set(pid, place);
  }
  const inSession = [...places].filter(([, place]) => place.session === id).map(([pid]) => pid);
  const isGone = () => (leader === undefined ? !reads.ofThisBoot(born) : leader !== born);
  const roots = inSession.length === 0 || isGone() ? [] : inSession;
  // One whose parent is not told is held by its session alone, and holds what it started.
  const processes = [...places].flatMap(([pid, { parent }]) =>
    parent === undefined ? [] : [{ pid, parent }],
  );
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

/** What a signal reaches for these processes: each group once, and alone each whose group is not told. */
function targetsOf(inside: readonly Inside[]): number[] {
  return [...new Set(inside.map(({ pid, group }) => (group === undefined ? pid : -group)))];
}

/** The group of a process, undefined when the system does not tell it. */
function groupOf(reads: SessionReads, pid: number): number | undefined {
  try {
    return reads.placeOf(pid)?.group;
  } catch (error) {
    if (error instanceof NoAnswer) return undefined;
    throw error;
  }
}

/**
 * Whether the leader of a container is still the process it was: the root a look without the list may take, since
 * the number of a leader that ended is given again.
 */
function sameLeader(reads: SessionReads, { id, born }: Container): number[] {
  return reads.startOf(id) === born ? [id] : [];
}

/**
 * The leader of the session, which leads the group of the command, while that group lives: what its wrapper and its
 * guard, whose child and own group it is, take as a root when the processes cannot be listed. A group answers while
 * one of its processes is not reaped, so one that has ended whole may still be found here.
 */
export function leaderOnly({ id }: Container): number[] {
  return signalTo(-id, 0) ? [id] : [];
}

/** What a stop of a container adds to the one stop. */
interface SessionStop {
  /** The process that stops its own session, the guard: it is spared until nothing else is left. */
  own?: number;
  roster?: Roster;
  record: StopRecord;
  /**
   * The leader as a root when the processes cannot be listed: `leaderOnly` for who watched it without a break, else
   * the leader only while it is the same process.
   */
  leader?: (container: Container) => number[];
  /** Told when the processes cannot be listed (see `unlistedOnce`). */
  unlisted?: (error: NoAnswer) => void;
}

/**
 * How a job in a container is looked at and signalled by the stop. The groups are read just before each signal,
 * from members whose pid and start were checked. A process that left on purpose (a double fork, whose parent
 * ended) is not one. The group of `own` is forced only at a look with nothing outside it: forcing it ends the guard,
 * which has to see the rest gone first. When the processes cannot be listed, a look holds what the `roster` found
 * and still lives, and the leader.
 */
export function sessionSteps(
  reads: SessionReads,
  container: Container,
  send: Send,
  {
    own,
    roster = new Roster(),
    record,
    leader = (of) => sameLeader(reads, of),
    unlisted,
  }: SessionStop,
): Steps<Inside> {
  const log = new StopLog(record, roster);
  const signal = (targets: readonly number[], name: NodeJS.Signals) => {
    for (const target of targets) send(target, name);
  };
  return {
    look: () => {
      try {
        return { held: insideOf(reads, container, roster), listed: true };
      } catch (error) {
        if (!(error instanceof NoAnswer)) throw error;
        unlisted?.(error);
        const found = roster.unlisted(leader(container), reads.startOf);
        const held = found.map((pid) => ({
          pid,
          // The leader leads its group.
          group: pid === container.id ? pid : groupOf(reads, pid),
        }));
        return { held, listed: false };
      }
    },
    keep: (stop) => log.keep(stop),
    left: (held) => held.some(({ pid }) => pid !== own),
    ask: (held) => signal(targetsOf(held), SIGNAL_OF.term),
    force: (held) => {
      const spared = targetsOf(held.filter(({ pid }) => pid === own));
      const others = targetsOf(held).filter((target) => !spared.includes(target));
      signal(others.length > 0 ? others : spared, SIGNAL_OF.kill);
    },
  };
}
