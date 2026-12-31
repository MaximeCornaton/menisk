import { describe, expect, test } from "bun:test";
import { clock } from "../../src/adapters/clock.ts";
import { NoAnswer, RefusedFact } from "../../src/adapters/no-answer.ts";
import {
  insideOf,
  leaderOnly,
  type Place,
  type SessionReads,
  sessionSteps,
} from "../../src/adapters/posix/sessions.ts";
import { climb, type Steps, stepOnce } from "../../src/adapters/stop.ts";
import type { Container } from "../../src/domain/container.ts";
import { Roster } from "../../src/domain/processes.ts";
import { NO_RECORD } from "../../src/domain/stop-record.ts";

// Which processes belong to a job, from a table of processes that a test changes between two looks.
const LEADER: Container = { kind: "session", id: 10, born: "b:100" };

function machine() {
  const table = new Map<number, { place: Place; start: string | undefined }>();
  const reads: SessionReads = {
    pids: () => [...table.keys()],
    startOf: (pid) => table.get(pid)?.start,
    placeOf: (pid) => table.get(pid)?.place,
    ofThisBoot: (born) => born.startsWith("b:"),
  };
  const put = (pid: number, session: number, group: number, parent: number, ticks: number) =>
    table.set(pid, { place: { session, group, parent }, start: `b:${ticks}` });
  return { table, reads, put };
}

describe("the members of a job by their parents", () => {
  test("a child that started in the same tick as its parent is a member", () => {
    const { reads, put } = machine();
    put(10, 10, 10, 1, 100);
    put(11, 10, 10, 10, 110);
    put(12, 12, 12, 11, 110);
    expect(
      insideOf(reads, LEADER)
        .map(({ pid }) => pid)
        .sort(),
    ).toEqual([10, 11, 12]);
  });

  test("a process that started before the parent it names is not", () => {
    const { reads, put } = machine();
    put(10, 10, 10, 1, 100);
    put(11, 10, 10, 10, 110);
    put(12, 12, 12, 11, 109);
    expect(
      insideOf(reads, LEADER)
        .map(({ pid }) => pid)
        .sort(),
    ).toEqual([10, 11]);
  });
});

describe("a boot that the system refuses to tell", () => {
  const refusing = (reads: SessionReads): SessionReads => ({
    ...reads,
    ofThisBoot: () => {
      throw new RefusedFact("the system refuses to tell when it started");
    },
  });

  test("is not asked when no process is left in the session", () => {
    const { reads, put } = machine();
    put(12, 12, 12, 1, 120);
    expect(insideOf(refusing(reads), LEADER)).toEqual([]);
  });

  test("leaves unknown what a session without its leader holds", () => {
    const { reads, put } = machine();
    put(11, 10, 10, 1, 110);
    expect(() => insideOf(refusing(reads), LEADER)).toThrow(RefusedFact);
  });
});

describe("the one rule at its edges", () => {
  test("a child with a start that cannot be read is a member, as the stop of a command always held it", () => {
    const { reads, put, table } = machine();
    put(10, 10, 10, 1, 100);
    put(11, 10, 10, 10, 110);
    table.set(12, { place: { session: 12, group: 12, parent: 11 }, start: undefined });
    expect(
      insideOf(reads, LEADER)
        .map(({ pid }) => pid)
        .sort(),
    ).toEqual([10, 11, 12]);
  });

  test("a child with a start that can be read whose parent has none is a member", () => {
    const { reads, put, table } = machine();
    put(10, 10, 10, 1, 100);
    put(11, 10, 10, 10, 110);
    put(12, 12, 12, 11, 90);
    table.set(11, { place: { session: 10, group: 10, parent: 10 }, start: undefined });
    expect(
      insideOf(reads, LEADER)
        .map(({ pid }) => pid)
        .sort(),
    ).toEqual([10, 11, 12]);
  });
});

describe("what a job held, from one look to the next", () => {
  test("a member found now with a start that cannot be read is held now and never remembered", () => {
    const { reads, put, table } = machine();
    put(10, 10, 10, 1, 100);
    put(11, 10, 10, 10, 110);
    table.set(11, { place: { session: 10, group: 10, parent: 10 }, start: undefined });
    const roster = new Roster();
    expect(
      insideOf(reads, LEADER, roster)
        .map(({ pid }) => pid)
        .sort(),
    ).toEqual([10, 11]);
    table.set(11, { place: { session: 99, group: 99, parent: 1 }, start: undefined });
    expect(insideOf(reads, LEADER, roster).map(({ pid }) => pid)).toEqual([10]);
  });

  test("a member stays after its parent ended, while it is the process that was seen", () => {
    const { reads, put, table } = machine();
    put(10, 10, 10, 1, 100);
    put(11, 10, 10, 10, 110);
    put(12, 12, 12, 11, 120);
    const roster = new Roster();
    expect(
      insideOf(reads, LEADER, roster)
        .map(({ pid }) => pid)
        .sort(),
    ).toEqual([10, 11, 12]);
    table.delete(11);
    put(12, 12, 12, 1, 120);
    expect(
      insideOf(reads, LEADER, roster)
        .map(({ pid }) => pid)
        .sort(),
    ).toEqual([10, 12]);
  });

  test("what a member starts in a session of its own after the parent of that member ended is held", () => {
    const { reads, put, table } = machine();
    put(10, 10, 10, 1, 100);
    put(11, 10, 10, 10, 110);
    put(12, 12, 12, 11, 120);
    const roster = new Roster();
    insideOf(reads, LEADER, roster);
    table.delete(11);
    put(12, 12, 12, 1, 120);
    put(13, 13, 13, 12, 130);
    expect(insideOf(reads, LEADER, roster)).toEqual([
      { pid: 10, group: 10 },
      { pid: 12, group: 12 },
      { pid: 13, group: 13 },
    ]);
  });

  test("what a stop found is held once its session is gone and the number of it was given again", () => {
    const { reads, put, table } = machine();
    put(10, 10, 10, 1, 500);
    put(11, 10, 10, 10, 510);
    put(12, 12, 12, 1, 120);
    const roster = new Roster([{ pid: 12, born: "b:120" }]);
    expect(insideOf(reads, LEADER, roster)).toEqual([{ pid: 12, group: 12 }]);
    table.delete(12);
    expect(insideOf(reads, LEADER, roster)).toEqual([]);
  });

  test("a number that another process has now is forgotten", () => {
    const { reads, put } = machine();
    put(10, 10, 10, 1, 100);
    put(11, 10, 10, 10, 110);
    const roster = new Roster();
    insideOf(reads, LEADER, roster);
    put(11, 99, 99, 1, 500);
    expect(insideOf(reads, LEADER, roster).map(({ pid }) => pid)).toEqual([10]);
  });

  test("a member that appears after the first look is added", () => {
    const { reads, put } = machine();
    put(10, 10, 10, 1, 100);
    const roster = new Roster();
    expect(insideOf(reads, LEADER, roster).map(({ pid }) => pid)).toEqual([10]);
    put(13, 10, 10, 10, 130);
    expect(
      insideOf(reads, LEADER, roster)
        .map(({ pid }) => pid)
        .sort(),
    ).toEqual([10, 13]);
  });

  test("the group is read again at each look, never kept", () => {
    const { reads, put } = machine();
    put(10, 10, 10, 1, 100);
    put(11, 10, 11, 10, 110);
    const roster = new Roster();
    const groups = () =>
      insideOf(reads, LEADER, roster)
        .map(({ group }) => group)
        .sort();
    expect(groups()).toEqual([10, 11]);
    put(11, 10, 12, 10, 110);
    expect(groups()).toEqual([10, 12]);
  });
});

describe("a container of another boot of the machine", () => {
  const BEFORE_THE_REBOOT: Container = { ...LEADER, born: "a:100" };

  test("holds nothing: the number of its session is a stranger's now", () => {
    const { reads, put } = machine();
    put(11, 10, 10, 1, 110);
    expect(insideOf(reads, BEFORE_THE_REBOOT)).toEqual([]);
    expect(insideOf(reads, LEADER)).toEqual([{ pid: 11, group: 10 }]);
  });
});

/** One KILL of a stop with no record, made at once: a look and its signal. */
const forceNow = <Held>(steps: Steps<Held>): void =>
  stepOnce(steps, { before: undefined, step: "kill", at: clock }).send();

describe("the ask of a stop of a container", () => {
  // A job that holds another job is stopped by each `menisk run` in turn: each gives one TERM to each group.
  test("gives one TERM to each group of the job, however many processes a group holds", () => {
    const { reads, put } = machine();
    put(10, 10, 10, 1, 100);
    put(11, 10, 10, 10, 110);
    put(12, 10, 10, 11, 110);
    put(13, 13, 13, 12, 120);
    const sent: [number, NodeJS.Signals][] = [];
    const steps = sessionSteps(reads, LEADER, (pid, name) => void sent.push([pid, name]), {
      own: 10,
      record: NO_RECORD,
    });
    steps.ask(steps.look().held);
    // The order of the groups is not a fact of the stop: what it gives is one TERM to each.
    expect(sent.sort(([a], [b]) => a - b)).toEqual([
      [-13, "SIGTERM"],
      [-10, "SIGTERM"],
    ]);
  });
});

describe("the one look of a stop of a container", () => {
  // Numbers of groups for a stop that sends nothing: the signals are recorded, no number reaches the system.
  const OWN_GROUP = 20;
  const OTHER_GROUP = 21;

  test("is not made again by a force, which signals what it is given", () => {
    const { reads, put } = machine();
    put(10, 10, 10, 1, 100);
    const failing: SessionReads = {
      ...reads,
      pids: () => {
        throw new NoAnswer("injected");
      },
    };
    let fallbacks = 0;
    const sent: [number, NodeJS.Signals][] = [];
    const steps = sessionSteps(
      failing,
      LEADER,
      (pid, name) => {
        sent.push([pid, name]);
      },
      {
        own: 10,
        record: NO_RECORD,
        unlisted: () => {
          fallbacks += 1;
        },
      },
    );
    steps.force([
      { pid: 10, group: OWN_GROUP },
      { pid: 11, group: OTHER_GROUP },
    ]);
    expect(fallbacks).toBe(0);
    expect(sent).toEqual([[-OTHER_GROUP, "SIGKILL"]]);
  });

  test("is the leader of the group of the command, while that group lives", async () => {
    const ended = Bun.spawn(["true"], { detached: true });
    await ended.exited;
    expect(leaderOnly({ ...LEADER, id: ended.pid })).toEqual([]);
    const leader = Bun.spawn(["sleep", "30"], { detached: true });
    try {
      expect(leaderOnly({ ...LEADER, id: leader.pid })).toEqual([leader.pid]);
    } finally {
      leader.kill("SIGKILL");
    }
  });
});

describe("the force of the group of the one that stops itself", () => {
  const OWN = { pid: 10, group: 20 };
  const forced = (held: { pid: number; group: number }[]) => {
    const sent: number[] = [];
    const { reads } = machine();
    sessionSteps(reads, LEADER, (pid) => void sent.push(pid), {
      own: OWN.pid,
      record: NO_RECORD,
    }).force(held);
    return sent;
  };

  test("waits while anything outside it is still there, what was just forced included", () => {
    expect(forced([OWN, { pid: 11, group: 20 }, { pid: 12, group: 21 }])).toEqual([-21]);
  });

  test("comes at the look that finds nothing outside it: the command shares it", () => {
    expect(forced([OWN, { pid: 11, group: 20 }])).toEqual([-20]);
  });
});

describe("a stop of a container whose processes cannot be listed", () => {
  const GRACE = 200;
  const CHILD_GROUP = 31;

  /** A machine whose listing fails when `failsAt` says so, and what a stop of the job sends on it. */
  function failing(failsAt: (listing: number) => boolean) {
    const { table, reads, put } = machine();
    let listings = 0;
    const sent: [number, NodeJS.Signals, number][] = [];
    const started = Date.now();
    return {
      table,
      put,
      sent,
      reads: {
        ...reads,
        pids: () => {
          if (failsAt(++listings)) throw new NoAnswer("injected");
          return reads.pids();
        },
      },
      send: (target: number, name: NodeJS.Signals) =>
        void sent.push([target, name, Date.now() - started]),
    };
  }
  const forcedOf = (sent: [number, NodeJS.Signals, number][]) =>
    sent.filter(([, name]) => name === "SIGKILL");

  test("forces what it had found before, however many looks fail after", async () => {
    const one = failing((listing) => listing > 1);
    one.put(11, 10, CHILD_GROUP, 1, 110);
    await climb(sessionSteps(one.reads, LEADER, one.send, { own: 10, record: NO_RECORD }), 0);
    expect(forcedOf(one.sent).map(([target]) => target)).toContain(-CHILD_GROUP);
  });

  test("does not cut the grace of what no record holds for one failed look", async () => {
    const one = failing((listing) => listing === 2);
    one.put(11, 10, CHILD_GROUP, 1, 110);
    // A start that cannot be read, as of a setuid program: it is held, and never remembered.
    one.table.set(11, {
      place: { session: 10, group: CHILD_GROUP, parent: 1 },
      start: undefined,
    });
    await climb(sessionSteps(one.reads, LEADER, one.send, { own: 10, record: NO_RECORD }), GRACE);
    const [first] = forcedOf(one.sent);
    expect(first?.[2]).toBeGreaterThanOrEqual(GRACE);
  });

  test("signals alone a process whose group the system does not tell", () => {
    const { reads, put } = machine();
    put(11, 10, CHILD_GROUP, 1, 110);
    const roster = new Roster([{ pid: 11, born: "b:110" }]);
    const untold: SessionReads = {
      ...reads,
      pids: () => {
        throw new NoAnswer("injected");
      },
      placeOf: () => {
        throw new NoAnswer("injected");
      },
    };
    const sent: number[] = [];
    forceNow(
      sessionSteps(untold, LEADER, (target) => void sent.push(target), {
        roster,
        record: NO_RECORD,
      }),
    );
    expect(sent).toEqual([11]);
  });

  test("knows that the leader leads its group, which it does not ask for", () => {
    const { reads, put } = machine();
    put(10, 10, 10, 1, 100);
    const untold = () => {
      throw new NoAnswer("injected");
    };
    const sent: number[] = [];
    const silent = { ...reads, pids: untold, placeOf: untold };
    forceNow(
      sessionSteps(silent, LEADER, (target) => void sent.push(target), { record: NO_RECORD }),
    );
    expect(sent).toEqual([-10]);
  });

  test("takes the leader for a root only while it is the process it was", () => {
    const { reads, put } = machine();
    const unlisted: SessionReads = {
      ...reads,
      pids: () => {
        throw new NoAnswer("injected");
      },
    };
    const sent = (ticks: number) => {
      put(10, 10, 10, 1, ticks);
      const targets: number[] = [];
      forceNow(
        sessionSteps(unlisted, LEADER, (target) => void targets.push(target), {
          record: NO_RECORD,
        }),
      );
      return targets;
    };
    expect([sent(100), sent(900)]).toEqual([[-10], []]);
  });
});

describe("the stop of the one that stops its own session", () => {
  test("asks and forces nothing once it is alone: it waits for no one", async () => {
    const { reads, put } = machine();
    put(10, 10, 10, 1, 100);
    const sent: number[] = [];
    const steps = sessionSteps(reads, LEADER, (target) => void sent.push(target), {
      own: 10,
      record: NO_RECORD,
    });
    expect(await climb(steps, 10_000)).toBeUndefined();
    expect(sent).toEqual([]);
  });
});
