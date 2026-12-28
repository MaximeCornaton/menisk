import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { clock } from "../../src/adapters/clock.ts";
import { NoAnswer } from "../../src/adapters/no-answer.ts";
import { identityOf, membersOf, stepJob, thisProcess } from "../../src/adapters/processes.ts";
import { QueueStore } from "../../src/adapters/queue-store.ts";
import {
  aliveOf,
  followed,
  freePlaces,
  type Held,
  placesSeen,
  type Sweeping,
  sweep,
} from "../../src/app/end-places.ts";
import { seenView } from "../../src/app/queue-status.ts";
import { endRun } from "../../src/app/run-job.ts";
import type { Reading } from "../../src/domain/awake.ts";
import { PATIENCE, placesEnded, type StopStep } from "../../src/domain/end-of-place.ts";
import { type ProcessIdentity, Roster, textOf } from "../../src/domain/processes.ts";
import { MINUTE } from "../../src/domain/units.ts";
import { type ReadyScript, readyScript } from "../ready-script.ts";
import {
  forceOnce,
  inAct,
  inReadAct,
  NO_STRAIN,
  ORIGIN,
  readingAgo,
  readingSlept,
  shownAs,
  simulatedProcess,
  spanOf,
  storedJobs,
  type TestClock,
  taskNamed,
  testActs,
  testClock,
} from "../support.ts";
import { until, untilHeld } from "../until.ts";

const KILLED = { pid: 2 ** 30, born: "before" };

let store: QueueStore;
let command: Bun.Subprocess<"ignore", "pipe">;
/** The time of the sweeps of a test: it starts now, and runs only when the test says so. */
let machine: TestClock;
beforeEach(async () => {
  machine = testClock(clock.now());
  store = new QueueStore(":memory:", simulatedProcess());
  // Does not stop when asked.
  const script = readyScript({
    setUp: "trap '' TERM; sleep 300 &",
    say: "echo ready",
    goesOn: "while true; do sleep 0.1; done",
  });
  command = Bun.spawn(["/bin/sh", "-c", script], { detached: true });
  await command.stdout.getReader().read();
});
afterEach(async () => {
  store.close();
  try {
    process.kill(-command.pid, "SIGKILL");
  } catch {
    // Gone already.
  }
  await command.exited;
});

const lives = () => identityOf(command.pid) !== undefined;

/** A look at the jobs, then the sweep of them, as the act `status` runs it. */
const sweepOf = (into: QueueStore, ports: Partial<Sweeping> = {}) =>
  testActs().run("status", (act) => {
    const { jobs, stops } = inReadAct(into, () => ({
      jobs: storedJobs(into),
      stops: into.stops(),
    }));
    const system = { members: membersOf, step: stepJob };
    return sweep(into, act, jobs, stops, { ...system, ...ports }, machine);
  });
/** What the sweep found each job nobody watches to hold. */
const watch = (into: QueueStore, ports: Partial<Sweeping> = {}) => sweepOf(into, ports).held;
/** Frees the places that have ended by the rule, from what the jobs were found to hold. */
const free = (from: QueueStore, held: Held = new Map()) =>
  inAct(from, () => {
    const jobs = storedJobs(from);
    const alive = aliveOf(followed(jobs, from.stops()), held);
    freePlaces(from, placesEnded(jobs, alive, machine.now()));
  });
/** A step as the program makes it, written down, whose signal is only noted in `given`. */
const noting =
  (given: StopStep[]): Sweeping["step"] =>
  (...args) => {
    const { stop } = stepJob(...args);
    const [, , , { step }] = args;
    return {
      stop,
      send: () => {
        if (step) given.push(step);
      },
    };
  };
const jobsOf = (from: QueueStore) => inAct(from, () => storedJobs(from));
/** The whole sweep, then the places it ends, as `status` runs them. */
const swept = (into: QueueStore) => free(into, watch(into));

/** Sweeps a command that ignores TERM to its end: asked, then forced once the grace has passed, then found gone. */
async function sweptToTheEnd(into: QueueStore): Promise<void> {
  swept(into);
  machine.run(PATIENCE.grace);
  swept(into);
  await sweptUntilFreed(into);
}

/** What a KILL reached ends a moment later, each process by itself: sweeps until one finds nothing of the job. */
const sweptUntilFreed = (into: QueueStore) =>
  until(() => {
    swept(into);
    return jobsOf(into).length === 0;
  });

/** A job of one minute, started two minutes ago. */
function pastItsLimit(
  wrapper: ProcessIdentity,
  born = identityOf(command.pid)?.born ?? "",
  started: Reading = readingAgo(120_000),
  into: QueueStore = store,
): void {
  inAct(into, () => {
    const id = into.add({
      ...wrapper,
      session: 1,
      class: "other",
      task: taskNamed("task"),
      line: shownAs(["command"]),
      folder: "/",
      content: null,
      priority: false,
      defaultCost: 1,
      weight: 1,
      timeout: 1,
      queuedAt: ORIGIN.wall,
      queuedAwake: ORIGIN.awake,
    });
    into.start(id, 1, started);
    into.holdFor(wrapper, { pid: command.pid, born });
  });
}

test("a command left behind by a killed wrapper is forced to stop at its limit", async () => {
  pastItsLimit(KILLED);
  await sweptToTheEnd(store);
  expect(jobsOf(store)).toEqual([]);
});

test("a command is left alone while the machine has not run its limit, whatever the calendar says", async () => {
  // Twenty minutes by the calendar, thirty seconds awake: the machine slept.
  pastItsLimit(KILLED, undefined, readingSlept(20 * MINUTE, 30_000));
  swept(store);
  expect(lives()).toBe(true);
  expect(inAct(store, () => store.running())).toHaveLength(1);
});

/** A job that an older menisk started has no awake stamp: the sweep reads the calendar, as it did. */
describe("a job that an older menisk started, with no awake stamp", () => {
  async function sweptAfter(startedAgo: number) {
    const folder = mkdtempSync(join(tmpdir(), "menisk-"));
    try {
      const path = join(folder, "queue.db");
      const filed = new QueueStore(path, simulatedProcess());
      pastItsLimit(KILLED, undefined, readingAgo(startedAgo), filed);
      const db = new Database(path);
      db.run("update job set started_awake = null");
      db.close();
      if (startedAgo >= MINUTE) await sweptToTheEnd(filed);
      else swept(filed);
      const left = jobsOf(filed);
      filed.close();
      return left;
    } finally {
      rmSync(folder, { recursive: true });
    }
  }

  test("has its place freed and its command stopped once the calendar says its limit has passed", async () => {
    expect(await sweptAfter(2 * MINUTE)).toEqual([]);
  });

  test("is left alone before: the missing stamp is not an end", async () => {
    expect(await sweptAfter(30_000)).toHaveLength(1);
    expect(lives()).toBe(true);
  });
});

test("a sweep writes down what it finds of a command left behind before it asks, and then what it forces", async () => {
  pastItsLimit(KILLED);
  swept(store);
  const stopNow = () => inAct(store, () => [...store.stops().values()])[0];
  expect(stopNow()?.killDue).toBeNull();
  expect(stopNow()?.found.map(({ pid }) => pid)).toContain(command.pid);
  machine.run(PATIENCE.grace);
  swept(store);
  expect(stopNow()?.killDue).not.toBeNull();
});

/** A `menisk run` at a terminal killed during its stop: the command has ended, one it had started lives on. */
describe("the stop of a command at a terminal whose maker died", () => {
  async function orphaned() {
    const script = readyScript({
      setUp: "trap '' TERM",
      say: "echo ready",
      goesOn: "exec sleep 60",
    });
    const orphan = Bun.spawn(["/bin/sh", "-c", script]);
    await orphan.stdout.getReader().read();
    const identity = identityOf(orphan.pid);
    if (!identity) throw new Error("the orphan has started");
    pastItsLimit(KILLED);
    inAct(store, () => {
      store.holdFor(KILLED, KILLED);
      store.keepStop(KILLED, { asked: readingAgo(60_000), killDue: null, found: [identity] });
    });
    return orphan;
  }

  test("is gone on with by the sweep, which holds the place until nothing of it is left", async () => {
    const orphan = await orphaned();
    try {
      swept(store);
      expect(jobsOf(store)).toHaveLength(1);
      await orphan.exited;
      expect(orphan.signalCode).toBe("SIGKILL");
      swept(store);
      expect(jobsOf(store)).toEqual([]);
    } finally {
      orphan.kill("SIGKILL");
    }
  });
});

test("its place is not given back before it was asked to stop, however long after its limit", () => {
  pastItsLimit(KILLED);
  free(store);
  expect(lives()).toBe(true);
  expect(jobsOf(store)).toHaveLength(1);
});

test("a wrapper that lives keeps its place and its command, whatever the clock says", async () => {
  pastItsLimit(thisProcess());
  swept(store);
  expect(lives()).toBe(true);
  expect(inAct(store, () => store.running())).toHaveLength(1);
});

test("another process with the pid of the command is left alone", async () => {
  pastItsLimit(KILLED, "before");
  swept(store);
  expect(lives()).toBe(true);
  expect(jobsOf(store)).toEqual([]);
});

describe("a job with a container", () => {
  const container = { kind: "session" as const, id: 0, born: "" };

  /** Its guard is gone, and led the session of `leader`: that of the process of the test unless it says otherwise. */
  function withContainer(ageMs: number, own: ProcessIdentity = KILLED, leader = command.pid) {
    const born = identityOf(leader)?.born ?? "";
    return inAct(store, () => {
      const id = store.add({
        ...own,
        session: 1,
        class: "other",
        task: taskNamed("task"),
        line: shownAs(["command"]),
        folder: "/",
        content: null,
        priority: false,
        defaultCost: 1,
        weight: 1,
        timeout: 1,
        queuedAt: ORIGIN.wall,
        queuedAwake: ORIGIN.awake,
      });
      store.start(id, 1, readingAgo(ageMs));
      store.holdFor(own, KILLED);
      // The leader is the process the test started: its session is that of this test, not its own.
      store.holdContainer({
        container: { ...container, id: leader, born },
        wrapper: own,
        command: KILLED,
        startedAt: Date.now(),
      });
      return id;
    });
  }

  test("is only read when its wrapper and its guard are both gone", async () => {
    withContainer(1, thisProcess());
    expect([...watch(store).entries()]).toEqual([]);
    store.close();
    store = new QueueStore(":memory:", simulatedProcess());
    withContainer(1);
    expect([...watch(store).keys()]).toEqual([textOf(KILLED)]);
  });

  test("holds what cannot be read: not told is not none", async () => {
    withContainer(1);
    const unreadable = () => {
      throw new NoAnswer("not told");
    };
    expect([...watch(store, { members: unreadable }).entries()]).toEqual([
      [textOf(KILLED), "unread"],
    ]);
  });

  test("holds its place while it has members, even without the process that watched it", async () => {
    const id = withContainer(70_000);
    free(store, watch(store));
    expect(jobsOf(store).map((one) => one.id)).toEqual([id]);
  });

  test("a job that was not read holds its place, as one that cannot be read does", () => {
    const id = withContainer(70_000);
    free(store);
    expect(jobsOf(store).map((one) => one.id)).toEqual([id]);
  });

  test("ends when its members are gone, and holds with one, however long, while no stop was asked", () => {
    withContainer(70_000);
    free(store, new Map([[textOf(KILLED), "empty" as const]]));
    expect(jobsOf(store)).toEqual([]);
    withContainer(120_000);
    free(store, new Map([[textOf(KILLED), "holds" as const]]));
    expect(jobsOf(store)).toHaveLength(1);
  });

  test("is stopped in two steps by two sweeps, none waiting: TERM, then KILL once the grace has passed", () => {
    const id = withContainer(120_000);
    const given: StopStep[] = [];
    const ports = { step: noting(given) };
    // A sweep answers at once: the only wait it could make is one that holds its thread.
    const slept = spyOn(Bun, "sleepSync");
    let held = watch(store, ports);
    expect(slept).not.toHaveBeenCalled();
    slept.mockRestore();
    expect(given).toEqual(["term"]);
    // Its place waits for the force: freeing it now would lose the second step.
    free(store, held);
    expect(jobsOf(store).map((one) => one.id)).toEqual([id]);
    // Too soon: nothing.
    watch(store, ports);
    expect(given).toEqual(["term"]);
    machine.run(PATIENCE.grace);
    held = watch(store, ports);
    expect(given).toEqual(["term", "kill"]);
    // The sweep that forces gives nothing back: what it forced may still live, with its memory.
    free(store, held);
    expect(jobsOf(store).map((one) => one.id)).toEqual([id]);
    // Nothing was forced in truth: a later sweep finds it, forces it again, and its place still waits.
    held = watch(store, ports);
    expect(given).toEqual(["term", "kill", "kill"]);
    free(store, held);
    expect(jobsOf(store).map((one) => one.id)).toEqual([id]);
  });

  test("leaves the look out of date only when the row of its stop says more than the look had", async () => {
    // It starts a member only when asked: between two sweeps nothing is new that the test did not start.
    const one = await starter();
    one.start();
    withContainer(120_000, KILLED, one.identity.pid);
    const ports = { step: noting([]) };
    const outdated = () => sweepOf(store, ports).outdated;
    // The TERM writes the row, the first KILL stamps it, then nothing is left to write.
    expect(outdated()).toBe(true);
    machine.run(PATIENCE.grace);
    expect(outdated()).toBe(true);
    expect(outdated()).toBe(false);
    // A member that started since the last sweep is one the row did not have.
    one.start();
    expect(outdated()).toBe(true);
    expect(outdated()).toBe(false);
  });

  test("whose stop is over gives its place back before its limit, with something left, and is signalled no more", () => {
    const id = withContainer(1_000);
    inAct(store, () => store.keepStop(KILLED, { asked: machine.now(), killDue: null, found: [] }));
    const given: StopStep[] = [];
    const ports = { step: noting(given) };
    machine.run(PATIENCE.grace);
    free(store, watch(store, ports));
    machine.run(PATIENCE.lastWait - 1);
    free(store, watch(store, ports));
    expect(jobsOf(store).map((one) => one.id)).toEqual([id]);
    machine.run(1);
    free(store, watch(store, { members: membersOf, step: noting([]) }));
    expect(jobsOf(store)).toEqual([]);
    expect(given).toEqual(["kill", "kill"]);
  });

  describe("asked to end by a sweep, with a child that outlives the TERM", () => {
    const STUBBORN = '$SIG{TERM} = "IGNORE";';
    /** Says that it was asked, and ends when the test tells it to: how slow it is depends on no clock. */
    const SLOW = '$SIG{TERM} = sub { print "asked\\n" }; $SIG{USR1} = sub { exit 0 };';
    const OWN_SESSION = "POSIX::setsid();";
    const leaders: Bun.Subprocess[] = [];
    const children: ProcessIdentity[] = [];
    afterEach(async () => {
      for (const { pid } of children.splice(0).filter(isAlive)) process.kill(pid, "SIGKILL");
      for (const leader of leaders.splice(0)) {
        leader.kill("SIGKILL");
        await leader.exited;
      }
    });
    const isAlive = ({ pid, born }: ProcessIdentity) => identityOf(pid)?.born === born;

    /** An abandoned job whose leader ends at a TERM and whose child does what `program` says. */
    async function abandoned(program: string) {
      const child = `use POSIX; $| = 1; ${program} print "$$\\n"; while (1) { select(undef, undef, undef, 0.05) }`;
      const leader = Bun.spawn(["/bin/sh", "-c", `perl -e '${child}' & wait`], {
        detached: true,
        stdout: "pipe",
      });
      leaders.push(leader);
      const output = leader.stdout.getReader();
      const says = async () => new TextDecoder().decode((await output.read()).value).trim();
      const identity = identityOf(Number(await says()));
      if (!identity) throw new Error("the child ended before it was read");
      children.push(identity);
      return { id: withContainer(120_000, KILLED, leader.pid), leader, child: identity, says };
    }
    /** One sweep, as `menisk status` makes it: whether the job still has its place after it. */
    const swept = () => {
      free(store, watch(store));
      return jobsOf(store).length === 1;
    };
    const stopOf = (id: number) => inAct(store, () => store.stops().get(id));

    test.each([
      ["in the session", STUBBORN],
      ["in a session of its own", `${OWN_SESSION} ${STUBBORN}`],
    ])(
      "%s, that ignores it: its place is held, it is forced after the grace, then freed",
      async (_, program) => {
        const { leader, child } = await abandoned(program);
        expect(swept()).toBe(true);
        await leader.exited;
        // Its parent is gone: only the stop knows it.
        expect([swept(), isAlive(child)]).toEqual([true, true]);
        machine.run(PATIENCE.grace);
        expect(swept()).toBe(true);
        await until(() => !isAlive(child));
        expect(swept()).toBe(false);
      },
    );

    test.each([
      ["in the session", SLOW],
      ["in a session of its own", `${OWN_SESSION} ${SLOW}`],
    ])(
      "%s, that is slow to end: its place is held until then, and nothing is forced",
      async (_, program) => {
        const { id, leader, child, says } = await abandoned(program);
        expect(swept()).toBe(true);
        await leader.exited;
        expect(await says()).toBe("asked");
        expect([swept(), isAlive(child)]).toEqual([true, true]);
        process.kill(child.pid, "SIGUSR1");
        await until(() => !isAlive(child));
        expect(stopOf(id)?.killDue).toBeNull();
        expect(swept()).toBe(false);
      },
    );

    test("is held against a reading made before the stop was written down", async () => {
      const { id, leader, child } = await abandoned(`${OWN_SESSION} ${STUBBORN}`);
      expect(swept()).toBe(true);
      await leader.exited;
      // Another process listed the members after the TERM, and knew of no stop when it did.
      free(store, new Map([[textOf(KILLED), "empty" as const]]));
      expect(jobsOf(store).map((one) => one.id)).toEqual([id]);
      process.kill(child.pid, "SIGKILL");
      await until(() => !isAlive(child));
      free(store, new Map([[textOf(KILLED), "empty" as const]]));
      expect(jobsOf(store)).toEqual([]);
    });
  });

  test("a pid that another process has since the last sweep is not signalled, and holds nothing", async () => {
    withContainer(120_000, KILLED, KILLED.pid);
    const reused = { pid: command.pid, born: "before" };
    inAct(store, () =>
      store.keepStop(KILLED, { asked: readingAgo(60_000), killDue: null, found: [reused] }),
    );
    swept(store);
    expect(jobsOf(store)).toEqual([]);
    expect(lives()).toBe(true);
  });

  /** A look that judges, after which `meanwhile` happens: the acting look comes later, with the queue held. */
  const judgingThen =
    (meanwhile: () => void): Sweeping["members"] =>
    (...args) => {
      const held = membersOf(...args);
      meanwhile();
      return held;
    };

  test("is held and forced for what starts while the sweep waits for the queue", async () => {
    const path = onFile();
    // The child ignores TERM from its fork on; its parent does not, and leaves it to nothing but the row.
    const ignoring = readyScript({
      setUp: `trap '' TERM; ${apart()} trap - TERM`,
      say: ":",
      goesOn: "",
    });
    const one = await starter(ignoring, { setUp: "" });
    one.start();
    withContainer(120_000, KILLED, one.identity.pid);
    watch(store, {
      members: judgingThen(() => {
        // Let go once the process asked for has said its pid: the acting look comes after it, however long it took.
        holdQueue(path, one.said);
        one.ask();
      }),
    });
    const late = one.newest();
    await one.child.exited;
    machine.run(PATIENCE.grace);
    watch(store);
    await until(() => !aliveNow(late));
  });

  test("what only the judging look found is written: its parent may end before the acting one", async () => {
    const one = await starter(apart(), { setUp: "" });
    const late = one.start();
    withContainer(120_000, KILLED, one.identity.pid);
    watch(store, {
      members: judgingThen(() => {
        process.kill(one.identity.pid, "SIGKILL");
        untilHeld(() => !aliveNow(one.identity));
      }),
    });
    const [stop] = inAct(store, () => [...store.stops().values()]);
    expect(stop?.found.map(({ pid }) => pid)).toContain(late.pid);
  });

  test("who only looks and who sweeps say the same of a place whose processes cannot be read", () => {
    const id = withContainer(120_000);
    inAct(store, () =>
      store.keepStop(KILLED, {
        asked: readingAgo(45_000, machine.now()),
        killDue: null,
        found: [],
      }),
    );
    const unread = () => {
      throw new NoAnswer("not told");
    };
    const seen = () =>
      inReadAct(store, () =>
        placesSeen(storedJobs(store), store.stops(), unread, machine.now()).ended.has(id),
      );
    const sweptOnce = () => {
      free(store, watch(store, { members: unread, step: noting([]) }));
      return jobsOf(store).length === 0;
    };
    expect([seen(), sweptOnce()]).toEqual([false, false]);
    machine.run(PATIENCE.lastWait);
    expect([seen(), sweptOnce()]).toEqual([true, true]);
  });

  test("is not given again a step that another sweep gave while this one judged", () => {
    withContainer(120_000);
    const given: StopStep[] = [];
    let other = false;
    watch(store, {
      step: noting(given),
      members: judgingThen(() => {
        if (other) return;
        other = true;
        watch(store, { step: noting(given) });
      }),
    });
    expect(given).toEqual(["term"]);
  });

  test("holds what another sweep found while this one judged", async () => {
    withContainer(120_000);
    // In a group of its own, as what a job holds is: a stop signals by group, and ours is the runner's.
    const orphan = Bun.spawn(["sleep", "60"], { detached: true });
    started.push(orphan);
    const found = [identified(orphan.pid)];
    watch(store, {
      members: judgingThen(() =>
        inAct(store, () =>
          store.keepStop(KILLED, {
            asked: readingAgo(60_000, machine.now()),
            killDue: null,
            found,
          }),
        ),
      ),
    });
    await orphan.exited;
    expect(orphan.signalCode).toBe("SIGKILL");
  });

  test("is not looked at again once another process has ended its place", () => {
    const id = withContainer(120_000);
    let looks = 0;
    watch(store, {
      members: judgingThen(() => inAct(store, () => store.remove(id))),
      step: (...args) => {
        looks += 1;
        return stepJob(...args);
      },
    });
    expect(looks).toBe(0);
  });

  test("is not stopped before that: its limit may be far, its members still serve", async () => {
    withContainer(70_000);
    watch(store);
    expect(lives()).toBe(true);
  });

  test("takes its stop a step further when it cannot be read, and keeps its place", () => {
    const id = withContainer(120_000);
    const given: StopStep[] = [];
    const unreadable = () => {
      throw new NoAnswer("not told");
    };
    const held = watch(store, { members: unreadable, step: noting(given) });
    free(store, held);
    expect(given).toEqual(["term"]);
    expect(jobsOf(store).map((one) => one.id)).toEqual([id]);
  });

  test("is said abandoned when its members were read and its limit and last wait have passed, else unread", () => {
    const id = withContainer(120_000);
    const holds = () => [1];
    const unread = () => {
      throw new NoAnswer("not told");
    };
    const seen = (members: typeof holds) =>
      testActs().run("live", (act) => seenView(store, act, members)).running;
    // Counted until a sweep has asked it to stop.
    expect(seen(holds).map((job) => [job.stranded, job.counted])).toEqual([["abandoned", true]]);
    expect(seen(unread).map((job) => [job.stranded, job.counted])).toEqual([
      ["cannot be read", true],
    ]);
    expect(seen(() => [])).toEqual([]);
    expect(jobsOf(store).map((one) => one.id)).toEqual([id]);
  });
});

/** What outlives its test, ended after it whatever it did. */
const started: { pid: number }[] = [];
const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true });
  for (const { pid } of started.splice(0)) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // Gone already.
    }
  }
});

const identified = (pid: number): ProcessIdentity => {
  const identity = identityOf(pid);
  if (!identity) throw new Error(`process ${pid} ended before it was read`);
  return identity;
};
const aliveNow = ({ pid, born }: ProcessIdentity) => identityOf(pid)?.born === born;

/** A `sleep` in the session of the command, which says its pid. */
const BESIDE = 'sleep 60 & echo $! >> "$0";';
/** A `sleep` started in a session of its own, which says its pid once it is in it. `first` is perl run before. */
const apart = (first = "") =>
  `perl -MPOSIX -e 'POSIX::setsid(); ${first} open F, ">>", $ARGV[0]; print F "$$\\n"; close F; exec "sleep", "60"' "$0" &`;

/**
 * A command that runs `starts` each time it is asked, after `setUp`. `ask` asks; `newest` returns the next process it
 * started, once that one has said its pid; `start` does both, for a test that calls it in the middle of a sweep,
 * which never waits.
 */
async function starter(
  starts = BESIDE,
  { setUp }: Pick<ReadyScript, "setUp"> = { setUp: "trap '' TERM" },
) {
  const folder = mkdtempSync(join(tmpdir(), "menisk-starter-"));
  folders.push(folder);
  const said = join(folder, "started");
  const script = readyScript({
    setUp,
    say: "echo ready",
    goesOn: `while read -r line; do sleep 0.1; ${starts} done; sleep 60`,
  });
  const child = Bun.spawn(["/bin/sh", "-c", script, said], {
    detached: true,
    stdin: "pipe",
    stdout: "pipe",
  });
  started.push(child);
  await child.stdout.getReader().read();
  const ask = () => {
    child.stdin.write("start\n");
    child.stdin.flush();
  };
  let taken = 0;
  const pids = () => (existsSync(said) ? readFileSync(said, "utf8").split("\n").slice(0, -1) : []);
  const newest = (): ProcessIdentity => {
    untilHeld(() => pids().length > taken);
    const pid = Number(pids()[taken++]);
    started.push({ pid });
    return identified(pid);
  };
  const start = (): ProcessIdentity => {
    ask();
    return newest();
  };
  return { child, identity: identified(child.pid), said, ask, newest, start };
}

/** A process of another program holds the queue of `path` until the file `said` says more; returns once it does. */
function holdQueue(path: string, said: string): void {
  const locked = `${path}.locked`;
  const holds = `
    import { Database } from "bun:sqlite";
    import { statSync, writeFileSync } from "node:fs";
    import { until } from ${JSON.stringify(join(import.meta.dir, "../until.ts"))};
    const db = new Database(${JSON.stringify(path)});
    const length = () => statSync(${JSON.stringify(said)}).size;
    const before = length();
    db.run("begin exclusive");
    writeFileSync(${JSON.stringify(locked)}, "");
    await until(() => length() > before);
    db.run("commit");
  `;
  started.push(Bun.spawn([process.execPath, "-e", holds]));
  untilHeld(() => existsSync(locked));
}

/** The store of the test, on a file that another connection can reach. */
function onFile(): string {
  const folder = mkdtempSync(join(tmpdir(), "menisk-sweep-"));
  folders.push(folder);
  const path = join(folder, "queue.db");
  store.close();
  store = new QueueStore(path, simulatedProcess());
  return path;
}

/** A job of a killed wrapper, past its limit, whose command is `command`. */
function leftWith(command: ProcessIdentity, into: QueueStore = store): number {
  pastItsLimit(KILLED, undefined, undefined, into);
  return inAct(into, () => {
    const [{ id } = { id: 0 }] = storedJobs(into);
    into.holdFor(KILLED, command);
    return id;
  });
}

test("a child in its own session, born just before the acting look, is written, held and then forced", async () => {
  const one = await starter(apart('$SIG{TERM} = "IGNORE";'), { setUp: "" });
  leftWith(one.identity);
  let late: ProcessIdentity | undefined;
  watch(store, {
    step: (...args) => {
      late = one.start();
      return stepJob(...args);
    },
  });
  // Its parent ends at the TERM: only the row knows the child.
  await one.child.exited;
  swept(store);
  expect(jobsOf(store)).toHaveLength(1);
  machine.run(PATIENCE.grace);
  swept(store);
  await until(() => late !== undefined && !aliveNow(late));
  await sweptUntilFreed(store);
});

test("a write that fails lets no signal leave, and the next sweep asks", async () => {
  const path = onFile();
  const one = await starter(BESIDE, { setUp: "" });
  leftWith(one.identity);
  const other = new Database(path);
  other.run(
    "create trigger refused before insert on job_stop begin select raise(abort, 'refused'); end",
  );
  expect(() => watch(store)).toThrow("refused");
  other.run("drop trigger refused");
  other.close();
  // A signal takes a moment to land, so none is waited for: had a TERM left, it would be what ended the command.
  one.child.kill("SIGHUP");
  await one.child.exited;
  expect(one.child.signalCode).toBe("SIGHUP");
  const given: StopStep[] = [];
  watch(store, { step: noting(given) });
  expect(given).toEqual([]);
});

test("a TERM is stamped after the wait for the queue and the look", () => {
  leftWith(identified(command.pid));
  watch(store, {
    step: (...args) => {
      machine.run(8_000);
      return stepJob(...args);
    },
  });
  const { wall, awake } = machine.now();
  expect(inAct(store, () => [...store.stops().values()])[0]?.asked).toEqual({ wall, awake });
});

test("a sweep with no step due and nothing new takes no exclusive lock", async () => {
  const one = await starter();
  leftWith(one.identity);
  swept(store);
  let writes = 0;
  const write = store.writeAct.bind(store);
  store.writeAct = (attempt, work) => {
    writes += 1;
    return write(attempt, work);
  };
  watch(store);
  expect(writes).toBe(0);
});

test("what a sweep finds inside the grace is kept, and ended once its parent has", async () => {
  const one = await starter();
  leftWith(one.identity);
  swept(store);
  const late = one.start();
  // Inside the grace: nothing is due, and what the look found is written.
  swept(store);
  one.child.kill("SIGKILL");
  await one.child.exited;
  machine.run(PATIENCE.grace);
  swept(store);
  await until(() => !aliveNow(late));
});

test("a sweep reaches no process by a number that another one has now, at a terminal", async () => {
  const stale = { pid: command.pid, born: "before" };
  forceOnce(null, stale, new Roster([stale]));
  // Had the step forced it, that KILL would be what ended it: a signal takes a moment to land, so none is waited for.
  command.kill("SIGHUP");
  await command.exited;
  expect(command.signalCode).toBe("SIGHUP");
});

test("the signal leaves after the act that wrote it has ended", () => {
  leftWith(identified(command.pid));
  let sent = 0;
  watch(store, {
    step: (...args) => {
      const { stop, send } = stepJob(...args);
      return {
        stop,
        send: () => {
          inAct(store, () => 0);
          sent += 1;
          send();
        },
      };
    },
  });
  expect(sent).toBe(1);
});

describe("a run whose stop left something", () => {
  const history = () => inAct(store, () => store.finishedSince(0));

  /** A run that has ended at its limit with `survivor` still there, as the run ends it (`endRun`). */
  async function endedWithSurvivor() {
    // In a group of its own, as what a job holds is.
    const survivor = Bun.spawn(["sleep", "60"], { detached: true });
    started.push(survivor);
    const found = [identified(survivor.pid)];
    const id = leftWith(identified(survivor.pid));
    // Asked a grace before, and its KILL step due now, as a run ends a stop.
    const stamped = () => {
      const { wall, awake } = machine.now();
      return { wall, awake };
    };
    const asked = stamped();
    machine.run(PATIENCE.grace);
    const left = { asked, killDue: stamped(), found };
    await endRun(
      { store, say: () => {}, acts: testActs() },
      {
        run: KILLED,
        task: taskNamed("task"),
        result: {
          end: "too long",
          peak: 1.5,
          peakedAt: undefined,
          complete: true,
          strain: NO_STRAIN,
          left,
        },
        content: undefined,
        readContent: () => Promise.resolve(undefined),
        history: {
          task: taskNamed("task"),
          session: 1,
          class: "other",
          lane: "small",
          outcome: "stopped",
          waited: spanOf(0),
          ran: spanOf(MINUTE),
          peak: 1.5,
          estimate: 1,
          strain: NO_STRAIN,
          peakedAwake: null,
          pressureAtStart: "normal",
        },
      },
    );
    return { id, survivor, left };
  }

  /** A sweep whose signals reach nothing: what it forces survives, as a process that no KILL ends. */
  const unreached = (given: StopStep[]) => free(store, watch(store, { step: noting(given) }));

  test("keeps its place with its stop written, until a sweep finds that nothing is left", async () => {
    const { id, survivor, left } = await endedWithSurvivor();
    expect(inAct(store, () => store.stop(id))).toEqual(left);
    const given: StopStep[] = [];
    unreached(given);
    expect([given, jobsOf(store).map((one) => one.id)]).toEqual([["kill"], [id]]);
    survivor.kill("SIGKILL");
    await survivor.exited;
    unreached(given);
    expect(jobsOf(store)).toEqual([]);
    expect(history()).toHaveLength(1);
  });

  test("gives its place back a last wait after the KILL, though what is left still lives", async () => {
    const { id, survivor } = await endedWithSurvivor();
    machine.run(PATIENCE.lastWait - 1);
    unreached([]);
    expect(jobsOf(store).map((one) => one.id)).toEqual([id]);
    machine.run(1);
    unreached([]);
    expect(jobsOf(store)).toEqual([]);
    expect(identityOf(survivor.pid)).toBeDefined();
    expect(history()).toHaveLength(1);
  });
});

test("two sweeps of one command left behind give one TERM", () => {
  leftWith(identified(command.pid));
  const given: StopStep[] = [];
  watch(store, { step: noting(given) });
  watch(store, { step: noting(given) });
  expect(given).toEqual(["term"]);
});

describe("a guard that has stopped, as by SIGSTOP", () => {
  const container = { kind: "session" as const, id: 0, born: "" };

  /** A guard that is stopped once it has set up, and a job it holds, `ageMs` into its limit of one minute. */
  async function stoppedGuard({ setUp, goesOn }: Omit<ReadyScript, "say">, ageMs: number) {
    const guard = Bun.spawn(["/bin/sh", "-c", readyScript({ setUp, say: "echo ready", goesOn })], {
      detached: true,
      stdout: "pipe",
    });
    started.push(guard);
    await guard.stdout.getReader().read();
    const identity = identified(guard.pid);
    process.kill(guard.pid, "SIGSTOP");
    const id = leftWith(identity);
    inAct(store, () => {
      store.start(id, 1, readingAgo(ageMs));
      store.holdContainer({
        container: { ...container, id: guard.pid, born: identity.born },
        wrapper: KILLED,
        command: identity,
        startedAt: Date.now(),
      });
    });
    return { guard, identity, id };
  }

  /** A guard with no trap and nothing beside it. */
  const SLEEPS = { setUp: "", goesOn: "exec sleep 60" };
  const IGNORES_TERM = { setUp: "trap '' TERM" };

  test("keeps neither its place nor its command once a stop was asked a grace and a last wait ago", async () => {
    const one = await stoppedGuard(SLEEPS, 1_000);
    inAct(store, () =>
      store.keepStop(KILLED, { asked: readingAgo(60_000), killDue: null, found: [] }),
    );
    swept(store);
    await until(() => one.guard.signalCode !== null);
    await sweptUntilFreed(store);
  });

  // Its command ignores TERM, so that only the KILL of a later step ends it: Linux keeps a TERM pending for a stopped
  // process, and macOS ends one with it.
  test.each([
    ["with a child of its own", { setUp: `${IGNORES_TERM.setUp}; sleep 60 &`, goesOn: "wait" }],
    ["alone in its session", { ...IGNORES_TERM, goesOn: "exec sleep 60" }],
  ])(
    "%s, with no stop asked, is asked once late on its limit, then forced, and its place freed",
    async (_, program) => {
      const one = await stoppedGuard(program, 120_000);
      swept(store);
      expect(jobsOf(store)).toHaveLength(1);
      machine.run(PATIENCE.grace);
      swept(store);
      await until(() => one.guard.signalCode !== null);
      expect(one.guard.signalCode).toBe("SIGKILL");
      await sweptUntilFreed(store);
    },
  );

  test("is not touched while it is not overdue", async () => {
    await stoppedGuard(SLEEPS, 95_000);
    const given: StopStep[] = [];
    free(store, watch(store, { step: noting(given) }));
    expect([given, jobsOf(store).length]).toEqual([[], 1]);
  });
});

/** A setuid program on macOS: its start cannot be read by who is not root, and it may still be signalled. */
test.skipIf(process.platform !== "darwin")(
  "a setuid program alone in an abandoned session ends at the first TERM",
  async () => {
    const leader = Bun.spawn(
      ["/bin/sh", "-c", "/usr/bin/top -l 0 > /dev/null & echo $!; read -r line"],
      {
        detached: true,
        stdin: "pipe",
        stdout: "pipe",
      },
    );
    started.push(leader);
    const top = Number(new TextDecoder().decode((await leader.stdout.getReader().read()).value));
    started.push({ pid: top });
    const session = identified(leader.pid);
    const id = leftWith(session);
    inAct(store, () =>
      store.holdContainer({
        container: { kind: "session", id: leader.pid, born: session.born },
        wrapper: KILLED,
        command: session,
        startedAt: Date.now(),
      }),
    );
    // The shell ends: the program is alone in its session.
    leader.stdin.end();
    await leader.exited;
    const runs = () => {
      try {
        return process.kill(top, 0);
      } catch {
        return false;
      }
    };
    await until(() => identityOf(top) === undefined && runs());
    swept(store);
    await until(() => !runs());
    // It was signalled from the look, and no record ever held it.
    expect(inAct(store, () => store.stops().get(id))).toMatchObject({ killDue: null, found: [] });
  },
);

test("freeing places forgets what an older menisk left of the jobs it freed", () => {
  const path = onFile();
  pastItsLimit(KILLED);
  inAct(store, () => {
    store.holdContainer({
      container: { kind: "session", id: command.pid, born: "born" },
      wrapper: KILLED,
      command: KILLED,
      startedAt: 1,
    });
    store.keepStop(KILLED, { asked: machine.now(), killDue: null, found: [] });
  });
  // An older menisk takes the row of the job and knows nothing of the rows beside it.
  const older = new Database(path);
  older.run("delete from job");
  older.close();
  free(store);
  expect(inAct(store, () => [store.containers(), [...store.stops()]])).toEqual([[], []]);
});
