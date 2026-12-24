import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NoAnswer } from "../../src/adapters/no-answer.ts";
import { identityOf, thisProcess } from "../../src/adapters/processes.ts";
import { QueueStore } from "../../src/adapters/queue-store.ts";
import {
  freePlaces,
  type Held,
  settle,
  stopLeftBehind,
  watchAbandoned,
} from "../../src/app/end-places.ts";
import { seenView } from "../../src/app/queue-status.ts";
import type { Reading } from "../../src/domain/awake.ts";
import type { ProcessIdentity } from "../../src/domain/processes.ts";
import { MINUTE } from "../../src/domain/rule.ts";
import {
  inAct,
  ORIGIN,
  readingAgo,
  readingAt,
  readingSlept,
  SeenStore,
  shownAs,
  simulatedProcess,
  taskNamed,
  testActs,
} from "../support.ts";
import { until } from "../until.ts";

const PATIENCE = { grace: 300, lastWait: 0 };
const KILLED = { pid: 2 ** 30, born: "before" };

let store: SeenStore;
let command: Bun.Subprocess<"ignore", "pipe">;
beforeEach(async () => {
  store = new SeenStore(":memory:", simulatedProcess());
  // Does not stop when asked.
  command = Bun.spawn(
    ["/bin/sh", "-c", "trap '' TERM; sleep 300 & echo ready; while true; do sleep 0.1; done"],
    { detached: true },
  );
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

/** The sweep of commands left behind, as the act `status` runs it. */
const sweepLeft = (into: QueueStore, patience = PATIENCE) => {
  const acts = testActs();
  return acts.run("status", (act) => stopLeftBehind(into, acts, act, patience));
};
/** The sweep of containers, as the act `status` runs it. */
const watch = (
  into: QueueStore,
  members?: Parameters<typeof watchAbandoned>[2],
  stop?: Parameters<typeof watchAbandoned>[3],
  patience?: Parameters<typeof watchAbandoned>[4],
) => testActs().run("status", (act) => watchAbandoned(into, act, members, stop, patience));
const free = (from: QueueStore, held?: Held) => inAct(from, () => freePlaces(from, held));
const jobsOf = (from: QueueStore) => inAct(from, () => from.jobs());
/** The whole sweep, then the places it ends, as `status` runs them. */
async function sweep(into: QueueStore): Promise<void> {
  const acts = testActs();
  free(into, await acts.run("status", (act) => settle(into, acts, act)));
}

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
    into.holdFor(id, { pid: command.pid, born });
  });
}

test("a command left behind by a killed wrapper is forced to stop at its limit", async () => {
  pastItsLimit(KILLED);
  await sweep(store);
  await until(() => !lives());
  expect(jobsOf(store)).toEqual([]);
});

test("a command is left alone while the machine has not run its limit, whatever the calendar says", async () => {
  // Twenty minutes by the calendar, thirty seconds awake: the machine slept.
  pastItsLimit(KILLED, undefined, readingSlept(20 * MINUTE, 30_000));
  await sweepLeft(store);
  free(store);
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
      await sweep(filed);
      const left = jobsOf(filed);
      filed.close();
      return left;
    } finally {
      rmSync(folder, { recursive: true });
    }
  }

  test("has its place freed and its command stopped once the calendar says its limit has passed", async () => {
    expect(await sweptAfter(2 * MINUTE)).toEqual([]);
    await until(() => !lives());
  });

  test("is left alone before: the missing stamp is not an end", async () => {
    expect(await sweptAfter(30_000)).toHaveLength(1);
    expect(lives()).toBe(true);
  });
});

test("the sweep that stops a command left behind writes down what it finds and forces", async () => {
  pastItsLimit(KILLED);
  await sweepLeft(store);
  const [stop] = inAct(store, () => [...store.stops().values()]);
  expect(stop?.forced).not.toBeNull();
  expect(stop?.found.map(({ pid }) => pid)).toContain(command.pid);
});

/** A `menisk run` at a terminal killed during its stop: the command has ended, one it had started lives on. */
describe("the stop of a command at a terminal whose maker died", () => {
  async function orphaned() {
    const orphan = Bun.spawn(["/bin/sh", "-c", "trap '' TERM; echo ready; exec sleep 60"]);
    await orphan.stdout.getReader().read();
    const identity = identityOf(orphan.pid);
    if (!identity) throw new Error("the orphan has started");
    pastItsLimit(KILLED);
    inAct(store, () => {
      const [{ id } = { id: 0 }] = store.jobs();
      store.holdFor(id, KILLED);
      store.keepStop(id, { asked: readingAgo(60_000), forced: null, found: [identity] });
    });
    return orphan;
  }

  test("is gone on with by the sweep, which holds the place until nothing of it is left", async () => {
    const orphan = await orphaned();
    try {
      const sweep = () => free(store, watch(store, undefined, undefined, PATIENCE));
      sweep();
      expect(jobsOf(store)).toHaveLength(1);
      await orphan.exited;
      expect(orphan.signalCode).toBe("SIGKILL");
      sweep();
      expect(jobsOf(store)).toEqual([]);
    } finally {
      orphan.kill("SIGKILL");
    }
  });
});

test("its place ends even when nothing stops it", () => {
  pastItsLimit(KILLED);
  free(store);
  expect(lives()).toBe(true);
  expect(jobsOf(store)).toEqual([]);
});

test("a wrapper that lives keeps its place and its command, whatever the clock says", async () => {
  pastItsLimit(thisProcess());
  await sweepLeft(store);
  free(store);
  expect(lives()).toBe(true);
  expect(inAct(store, () => store.running())).toHaveLength(1);
});

test("another process with the pid of the command is left alone", async () => {
  pastItsLimit(KILLED, "before");
  await sweepLeft(store);
  free(store);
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
      store.holdFor(id, KILLED);
      // The leader is the process the test started: its session is that of this test, not its own.
      store.holdContainer(id, {
        container: { ...container, id: leader, born },
        wrapper: own,
        command: KILLED,
        startedAt: Date.now(),
      });
      return id;
    });
  }

  test("is not left behind by the sweep of commands: its own stop, below, names its session", async () => {
    withContainer(120_000);
    await sweepLeft(store);
    expect(lives()).toBe(true);
  });

  test("is only read when its wrapper and its guard are both gone", async () => {
    withContainer(1, thisProcess());
    expect([...watch(store).entries()]).toEqual([]);
    store.close();
    store = new SeenStore(":memory:", simulatedProcess());
    const id = withContainer(1);
    expect([...watch(store).keys()]).toEqual([id]);
  });

  test("holds what cannot be read: not told is not none", async () => {
    const id = withContainer(1);
    const unreadable = () => {
      throw new NoAnswer("not told");
    };
    expect([...watch(store, unreadable).entries()]).toEqual([[id, "unread"]]);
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

  test("ends when its members are gone, or when what holds it has waited for long enough", async () => {
    const id = withContainer(70_000);
    free(store, new Map([[id, "empty" as const]]));
    expect(jobsOf(store)).toEqual([]);
    withContainer(120_000);
    free(store, new Map([[2, "holds" as const]]));
    expect(jobsOf(store)).toEqual([]);
  });

  test("is stopped in two steps by two sweeps, none waiting: TERM, then KILL once the grace has passed", async () => {
    const id = withContainer(120_000);
    const steps: boolean[] = [];
    const record = async (_c: unknown, _w: unknown, force: boolean) => void steps.push(force);
    const grace = { grace: 200, lastWait: 0 };
    const started = Date.now();
    let held = watch(store, undefined, record, grace);
    expect(Date.now() - started).toBeLessThan(150);
    expect(steps).toEqual([false]);
    // Its place waits for the force: freeing it now would lose the second step.
    free(store, held);
    expect(jobsOf(store).map((one) => one.id)).toEqual([id]);
    // Too soon: nothing.
    watch(store, undefined, record, grace);
    expect(steps).toEqual([false]);
    await Bun.sleep(250);
    held = watch(store, undefined, record, grace);
    expect(steps).toEqual([false, true]);
    // The sweep that forces gives nothing back: what it forced may still live, with its memory.
    free(store, held);
    expect(jobsOf(store).map((one) => one.id)).toEqual([id]);
    // Nothing was forced in truth: a later sweep finds it, forces it again, and its place still waits.
    held = watch(store, undefined, record, grace);
    expect(steps).toEqual([false, true, true]);
    free(store, held);
    expect(jobsOf(store).map((one) => one.id)).toEqual([id]);
  });

  describe("asked to end by a sweep, with a child that outlives the TERM", () => {
    /** Long enough for a sweep to look before it is over. */
    const grace = { grace: 600, lastWait: 0 };
    const STUBBORN = '$SIG{TERM} = "IGNORE";';
    const SLOW = "$SIG{TERM} = sub { select(undef, undef, undef, 0.3); exit 0 };";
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
      const said = await leader.stdout.getReader().read();
      const identity = identityOf(Number(new TextDecoder().decode(said.value)));
      if (!identity) throw new Error("the child ended before it was read");
      children.push(identity);
      return { id: withContainer(120_000, KILLED, leader.pid), leader, child: identity };
    }
    /** One sweep, as `menisk status` makes it: whether the job still has its place after it. */
    const sweep = () => {
      free(store, watch(store, undefined, undefined, grace));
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
        expect(sweep()).toBe(true);
        await leader.exited;
        // Its parent is gone: only the stop knows it.
        expect([sweep(), isAlive(child)]).toEqual([true, true]);
        await Bun.sleep(grace.grace);
        expect(sweep()).toBe(true);
        await until(() => !isAlive(child));
        expect(sweep()).toBe(false);
      },
    );

    test.each([
      ["in the session", SLOW],
      ["in a session of its own", `${OWN_SESSION} ${SLOW}`],
    ])(
      "%s, that is slow to end: its place is held until then, and nothing is forced",
      async (_, program) => {
        const { id, leader, child } = await abandoned(program);
        expect(sweep()).toBe(true);
        await leader.exited;
        expect([sweep(), isAlive(child)]).toEqual([true, true]);
        await until(() => !isAlive(child));
        expect(stopOf(id)?.forced).toBeNull();
        expect(sweep()).toBe(false);
      },
    );

    test("is held against a reading made before the stop was written down", async () => {
      const { id, leader, child } = await abandoned(`${OWN_SESSION} ${STUBBORN}`);
      expect(sweep()).toBe(true);
      await leader.exited;
      // Another process listed the members after the TERM, and knew of no stop when it did.
      free(store, new Map([[id, "empty" as const]]));
      expect(jobsOf(store).map((one) => one.id)).toEqual([id]);
      process.kill(child.pid, "SIGKILL");
      await until(() => !isAlive(child));
      free(store, new Map([[id, "empty" as const]]));
      expect(jobsOf(store)).toEqual([]);
    });
  });

  test("a pid that another process has since the last sweep is not signalled, and holds nothing", async () => {
    const id = withContainer(120_000, KILLED, KILLED.pid);
    const reused = { pid: command.pid, born: "before" };
    inAct(store, () => store.claimStop(id, [reused], readingAgo(60_000), PATIENCE.grace));
    free(store, watch(store, undefined, undefined, PATIENCE));
    expect(jobsOf(store)).toEqual([]);
    expect(lives()).toBe(true);
  });

  test("is stopped by one sweeper only, whoever asks at the same time", async () => {
    const folder = mkdtempSync(join(tmpdir(), "menisk-claim-"));
    try {
      const path = join(folder, "queue.db");
      const a = new QueueStore(path, simulatedProcess());
      const b = new QueueStore(path, simulatedProcess());
      const id = inAct(a, () =>
        a.add({
          ...KILLED,
          session: 1,
          class: "other",
          task: taskNamed("t"),
          line: shownAs(["l"]),
          folder: "/",
          content: null,
          priority: false,
          defaultCost: 1,
          weight: 1,
          timeout: 1,
          queuedAt: ORIGIN.wall,
          queuedAwake: ORIGIN.awake,
        }),
      );
      const claims = await Promise.all(
        [a, b, a, b].map((one) =>
          Promise.resolve().then(() =>
            inAct(one, () => one.claimStop(id, [], readingAt(1000), 10)),
          ),
        ),
      );
      expect(claims.filter((claim) => claim?.step === "term")).toHaveLength(1);
      expect(claims.filter((claim) => claim === undefined)).toHaveLength(3);
      expect(inAct(a, () => a.claimStop(id, [], readingAt(1005), 10))).toBeUndefined();
      expect(inAct(b, () => b.claimStop(id, [], readingAt(1010), 10)?.step)).toBe("kill");
      // A force is given again to what a later look finds: it ends what it finds once, however often it is given.
      expect(inAct(a, () => a.claimStop(id, [], readingAt(5000), 10)?.step)).toBe("kill");
      a.close();
      b.close();
    } finally {
      rmSync(folder, { recursive: true });
    }
  });

  test("is not stopped before that: its limit may be far, its members still serve", async () => {
    withContainer(70_000);
    watch(store, undefined, undefined, PATIENCE);
    expect(lives()).toBe(true);
  });

  test("is not stopped when what holds it cannot be read: a stop names only what it saw", async () => {
    withContainer(120_000);
    const unreadable = () => {
      throw new NoAnswer("not told");
    };
    const stopped: number[] = [];
    watch(store, unreadable, (_container, job) => void stopped.push(job.pid), PATIENCE);
    expect(stopped).toEqual([]);
    expect(lives()).toBe(true);
  });

  test("asked to stop and unread since, gives its place back a grace and a last wait after the ask", () => {
    const asked = (ago: number) => {
      const id = withContainer(120_000);
      inAct(store, () => store.keepStop(id, { asked: readingAgo(ago), forced: null, found: [] }));
      free(store, new Map([[id, "unread" as const]]));
      const held = jobsOf(store).length;
      inAct(store, () => store.remove(id));
      return held;
    };
    expect([asked(1_000), asked(60_000)]).toEqual([1, 0]);
  });

  test("is signalled for what was written down, what another maker wrote during the look included", () => {
    const id = withContainer(120_000);
    const theirs = { pid: 1_073_741_825, born: "theirs" };
    const asked = readingAgo(2 * PATIENCE.grace);
    const members = () => {
      inAct(store, () => store.keepStop(id, { asked, forced: null, found: [theirs] }));
      return [theirs.pid];
    };
    const claimed: unknown[] = [];
    watch(store, members, (_container, _job, _force, found) => claimed.push(found), PATIENCE);
    expect(claimed).toEqual([[theirs]]);
  });

  test("is abandoned when its members were read and its limit and last wait have passed, never when unread", () => {
    const id = withContainer(120_000);
    const holds = () => [1];
    const unread = () => {
      throw new NoAnswer("not told");
    };
    const seen = (members: typeof holds) =>
      testActs().run("live", (act) => seenView(store, act, members)).running;
    expect(seen(holds).map((job) => [job.stranded, job.counted])).toEqual([["abandoned", false]]);
    expect(seen(unread).map((job) => [job.stranded, job.counted])).toEqual([
      ["cannot be read", false],
    ]);
    expect(seen(() => [])).toEqual([]);
    expect(jobsOf(store).map((one) => one.id)).toEqual([id]);
  });
});
