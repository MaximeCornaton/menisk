// What the queue costs while jobs wait, on the real classes: one side (a version, see pairs.sh), each process
// calling `waitForTurn` as `menisk run` does. Locks are counted and timed at the two doors of the store, `writeAct` and `readAct`.
import { existsSync, rmSync } from "node:fs";

const [, , role, side, seconds, waiters, pollers, index, start] = process.argv as string[];
const root = `${import.meta.dir}/sides/${side}/src/`;
const { Connections } = await import(`${root}adapters/connections.ts`);
const { QueueStore } = await import(`${root}adapters/queue-store.ts`);
const { clock } = await import(`${root}adapters/clock.ts`);
const { thisProcess } = await import(`${root}adapters/processes.ts`);
const { Acts, ACT_WAITS } = await import(`${root}domain/acts.ts`);
const { NO_RECORD } = await import(`${root}domain/wait-record.ts`);
const { whileBusy } = await import(`${root}app/while-busy.ts`);
const { waitForTurn } = await import(`${root}app/wait-for-turn.ts`);
// `enterQueue` moved to a file of its own: each side is asked where it keeps it.
const arrivals = existsSync(`${root}app/arrival.ts`) ? "app/arrival.ts" : "app/wait-for-turn.ts";
const { enterQueue } = await import(`${root}${arrivals}`);
// A job that no other asked for: a version that marks its jobs reads it from an environment without a mark.
const parent = existsSync(`${root}domain/job-mark.ts`) ? (await import(`${root}domain/job-mark.ts`)).markOf({}) : undefined;

const PATH = `${import.meta.dir}/db/${side}.db`;
const SECONDS = Number(seconds);
const POLLERS = Number(pollers);
const ENDERS = 2;
const WAITERS = Number(waiters);
const SLOTS = 10;
/** One process is stalled this long inside the first lock of one of its polls, this often. */
const STALL = 500;
const STALL_EVERY = 3000;
/** Before every process is up. */
const RAMP = 2500;
const MACHINE = {
  capacity: { small: { each: 0.1, memory: 1, jobs: 2 }, large: { each: 8, memory: 100, jobs: SLOTS } },
  pressure: "normal",
};
const now = () => performance.timeOrigin + performance.now();
const locks = { write: [] as number[], read: [] as number[] };
let stallNext = false;

class Counted extends (QueueStore as any) {
  writeAct(attempt: unknown, work: () => unknown) {
    return this.#timed("write", (timed) => super.writeAct(attempt, timed), work);
  }
  readAct(attempt: unknown, work: () => unknown) {
    return this.#timed("read", (timed) => super.readAct(attempt, timed), work);
  }
  #timed(kind: "write" | "read", door: (timed: () => unknown) => unknown, work: () => unknown) {
    let from: number | undefined;
    try {
      return door(() => {
        from = now();
        if (stallNext) {
          stallNext = false;
          Bun.sleepSync(STALL);
        }
        return work();
      });
    } finally {
      if (from !== undefined) locks[kind].push(now() - from);
    }
  }
}
const open = () => new (Counted as any)(PATH, new Connections());
const acts = new Acts({ table: ACT_WAITS, clock, record: NO_RECORD });

if (role === "main") {
  for (const file of [PATH, `${PATH}-journal`]) rmSync(file, { force: true });
  const made = open();
  await acts.run("status", async (act: any) => {
    await made.writeAct(act.attempt(), () => undefined);
  });
  made.close();
  const t0 = String(now() + RAMP);
  const spawn = (who: string, i: number) =>
    Bun.spawn([process.execPath, import.meta.path, who, side!, seconds!, waiters!, pollers!, String(i), t0], { stdout: "pipe", stderr: "inherit" });
  const all = [...Array(POLLERS).keys()].map((i) => spawn("poller", i)).concat([...Array(ENDERS).keys()].map((i) => spawn("ender", i)));
  const out = await Promise.all(all.map(async (child) => JSON.parse(await new Response(child.stdout).text())));
  const flat = (key: string): number[] => out.flatMap((one) => one[key] ?? []).sort((a, b) => a - b);
  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
  const at = (values: number[], part: number) =>
    values.length ? Math.round(values[Math.min(values.length - 1, Math.floor(part * values.length))]! * 100) / 100 : null;
  const say = (values: number[]) => `n ${values.length} p50 ${at(values, 0.5)} p99 ${at(values, 0.99)} max ${at(values, 1)}`;
  const ends = flat("ends");
  const starts = flat("starts").slice(SLOTS);
  const gaps = starts.map((t, i) => t - ends[i]!).filter((x) => !Number.isNaN(x)).sort((a, b) => a - b);
  console.log(
    `${side}: exclusive/s ${(flat("write").length / SECONDS).toFixed(1)} held ${(sum(flat("write")) / SECONDS / 10).toFixed(1)}% | shared/s ${(flat("read").length / SECONDS).toFixed(1)} held ${(sum(flat("read")) / SECONDS / 10).toFixed(1)}% | polls gave up ${sum(flat("gave"))} of ${flat("polls").length} | give back p99 ${at(flat("back"), 0.99)} gave up ${sum(flat("lost"))} | cpu ${(sum(flat("cpu")) / SECONDS).toFixed(0)} ms/s\n  poll wait ${say(flat("polls"))}\n  give back ${say(flat("back"))}\n  free to start ${say(gaps)} | started ${flat("starts").length} | most running ${Math.max(...flat("over"))}`,
  );
  process.exit(0);
}

const store = open();
const out = { polls: [] as number[], back: [] as number[], ends: [] as number[], starts: [] as number[], gave: [0], lost: [0], over: [0], cpu: [0] };
const t0 = Number(start);
const end = t0 + SECONDS * 1000;
const sleep = (ms: number) => Bun.sleep(Math.max(0, ms));
/** The acts of the program, with what each poll waited for its locks. */
const counted = {
  run: (name: string, work: (act: any) => Promise<unknown>) =>
    acts.run(name, async (act: any) => {
      try {
        return await work(act);
      } finally {
        if (name === "runPoll") out.polls.push(act.waited());
      }
    }),
};
/** An act that gives back a place: what it waited, or that it gave up. True when it was done. */
async function giveBack(work: () => void): Promise<boolean> {
  let waited = 0;
  try {
    await acts.run("end", async (act: any) => {
      await whileBusy(act, (attempt: unknown) => store.writeAct(attempt, work));
      waited = act.waited();
    });
    out.back.push(waited);
    return true;
  } catch (error) {
    if (!String((error as Error).message).includes("busy")) throw error;
    out.lost[0]!++;
    return false;
  }
}

await sleep(t0 - now());
locks.write.length = 0;
locks.read.length = 0;
const cpu = process.cpuUsage();
if (role === "poller" && index === "0") setInterval(() => (stallNext = true), STALL_EVERY).unref();

if (role === "ender") {
  await sleep(300 + 50 * Number(index));
  for (let i = 0; now() < end; i++) {
    await giveBack(() => {
      store.remove(1);
      store.savePass(`k${index}${i % 50}`, clock.now().wall);
    });
    await sleep(100);
  }
} else {
  const self = thisProcess();
  const total = WAITERS + SLOTS;
  const mine = Math.floor(total / POLLERS) + (Number(index) < total % POLLERS ? 1 : 0);
  const stopped = sleep(end - now()).then(() => "SIGTERM");
  await Promise.all(
    [...Array(mine).keys()].map(async (k) => {
      await sleep(Math.random() * 2000);
      for (let life = 0; now() < end; life++) {
        const name = `job ${index} ${k} ${life}`;
        const task = { text: name };
        const identity = { ...self, session: 1000 + Number(index), class: "test", task, line: task, folder: "/x", priority: false, defaultCost: 1, timeout: 60 };
        const arrival = await enterQueue({ identity, givenCost: null, ofWrapper: false, parent, fresh: true, readContent: async () => undefined });
        const say = (text: string) => void (text.includes("busy") && out.gave[0]!++);
        const turn = await waitForTurn(arrival, { store, acts: counted, stopped, say, describe: () => "" }, () => MACHINE);
        if (turn.outcome !== "started") return;
        out.starts.push(now());
        await giveBackLater(turn.id, name);
      }
    }),
  );
}
async function giveBackLater(id: number, name: string): Promise<void> {
  await sleep(3000 + Math.random() * 4000);
  if (now() >= end) return;
  const given = await giveBack(() => {
    out.over.push(store.running().length);
    store.remove(id);
    store.savePass(name, clock.now().wall);
  });
  // Only a place that a job held lets another start: the enders give back none.
  if (given) out.ends.push(now());
}
const used = process.cpuUsage(cpu);
out.cpu = [(used.user + used.system) / 1000];
process.stdout.write(JSON.stringify({ ...out, ...locks }));
store.close();
process.exit(0);
