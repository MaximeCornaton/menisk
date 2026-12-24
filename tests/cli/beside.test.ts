import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { system } from "../../src/adapters/system.ts";
import { BESIDE_JOB } from "../../src/domain/queue.ts";
import { until } from "../until.ts";
import { MAIN, TestMachine } from "./machine.ts";

/** GB no machine has: such a job runs alone in its lane, and those behind it wait. */
const ALL = "1000";

let machine: TestMachine;
let folder: string;
beforeEach(() => {
  machine = new TestMachine();
  folder = join(machine.home, ".menisk");
});
afterEach(async () => {
  if (existsSync(folder)) chmodSync(folder, 0o700);
  await machine.stop();
});

/** A command that says when it starts and when it ends, and takes long enough for another to overlap it. */
const span = (name: string) => [
  "/bin/sh",
  "-c",
  `echo start ${name} >> $LOG; sleep 0.3; echo end ${name} >> $LOG`,
];
/** A command that says it started, and ends once the gate of its name is opened. */
const gated = (name: string) => [
  "/bin/sh",
  "-c",
  `echo start ${name} >> $LOG; while [ ! -e $LOG.${name} ]; do sleep 0.05; done; echo end ${name} >> $LOG`,
];
const open = (name: string) => writeFileSync(`${machine.log}.${name}`, "");
const started = (name: string) => until(() => machine.logged().includes(`start ${name}`));
const run = (command: string[], ...options: string[]) =>
  machine.menisk("run", ...options, "--", ...command);
/** A command that runs `script` with `menisk` as its `$0`, for the jobs it starts inside itself. */
const nesting = (script: string) => run(["/bin/sh", "-c", script, MAIN]);
/** Says `name` started, then starts `echo nested` as a job inside it once `go` is opened. */
const nestsOnGo = (name: string, ...options: string[]) =>
  nesting(
    `echo start ${name} >> $LOG; while [ ! -e $LOG.go ]; do sleep 0.05; done; "$0" run ${options.join(" ")} -- /bin/echo nested`,
  );

/** The queue as a first job makes it. */
async function makeQueue() {
  expect((await machine.result(run(["/bin/echo"]))).code).toBe(0);
}
function repair() {
  for (const name of readdirSync(folder))
    if (name.startsWith("queue.db")) rmSync(join(folder, name));
}

/** What a program that still runs has said on its error stream, as it comes, and all of it once it has ended. */
function listen(child: ReturnType<typeof run>) {
  let text = "";
  const all = (async () => {
    const decoder = new TextDecoder();
    for await (const chunk of child.stderr) text += decoder.decode(chunk, { stream: true });
    return text;
  })();
  return { all, says: (words: string) => until(() => text.includes(words)) };
}

/** The most of these commands that ran at one time, from what they wrote. */
function mostAtOnce(names: string[]): number {
  let running = 0;
  let most = 0;
  for (const line of machine.logged()) {
    const [event, name] = line.split(" ");
    if (!name || !names.includes(name)) continue;
    running += event === "start" ? 1 : -1;
    most = Math.max(most, running);
  }
  return most;
}

const THREE = ["a", "b", "c"];
const WAITS = "so it waits for the command beside the queue";
const BESIDE = "so the command runs beside the queue";

/** Every one of the three ran to its end, and never two of them at once. */
async function oneAtATime(children: ReturnType<typeof run>[]) {
  const ended = await Promise.all(children.map((child) => machine.result(child)));
  expect(ended.map(({ code }) => code)).toEqual([0, 0, 0]);
  const ends = machine.logged().filter((line) => THREE.includes(line.replace("end ", "")));
  expect(ends.sort()).toEqual(THREE.map((name) => `end ${name}`));
  expect(mostAtOnce(THREE)).toBe(1);
}

describe("a queue that is lost", () => {
  test("while three jobs wait: they run one at a time, and every one runs", async () => {
    const holder = run(gated("holder"), "--cost", ALL);
    await started("holder");
    const waiting = THREE.map((name) => run(span(name), "--cost", ALL));
    await until(() => machine.rows<{ n: number }>("select count(*) as n from job")[0]?.n === 4);
    machine.damageQueue();
    await oneAtATime(waiting);
    open("holder");
    expect((await machine.result(holder)).code).toBe(0);
  });

  test("before three jobs arrive, with nothing running: they run one at a time", async () => {
    await makeQueue();
    machine.damageQueue();
    await oneAtATime(THREE.map((name) => run(span(name))));
  });

  test("put right while two wait: both go back into it, and neither starts beside", async () => {
    await makeQueue();
    machine.damageQueue();
    const holder = run(gated("holder"));
    await started("holder");
    const waiters = ["a", "b"].map((name) => {
      const child = run(span(name));
      return { child, errors: listen(child) };
    });
    await Promise.all(waiters.map(({ errors }) => errors.says(WAITS)));
    repair();
    for (const { child, errors } of waiters) {
      expect(await child.exited).toBe(0);
      expect(await errors.all).not.toContain(BESIDE);
    }
    expect(machine.logged()).not.toContain("end holder");
    open("holder");
    expect((await machine.result(holder)).code).toBe(0);
  });

  test("whose holder is killed: the next starts, while the killed one's command lives on", async () => {
    await makeQueue();
    machine.damageQueue();
    const holder = run(gated("holder"));
    await started("holder");
    const next = run(span("a"));
    await listen(next).says(WAITS);
    holder.kill("SIGKILL");
    expect(await next.exited).toBe(0);
    expect(machine.logged()).not.toContain("end holder");
    open("holder");
    await until(() => machine.logged().includes("end holder"));
  });

  test("a stop ends the wait, and its command never starts", async () => {
    await makeQueue();
    machine.damageQueue();
    const holder = run(gated("holder"));
    await started("holder");
    const waiter = run(span("a"));
    await listen(waiter).says(WAITS);
    waiter.kill("SIGTERM");
    expect(await waiter.exited).toBe(143);
    expect(machine.logged()).not.toContain("start a");
    open("holder");
    expect((await machine.result(holder)).code).toBe(0);
  });

  test("a job inside the command beside it is marked, and starts at once", async () => {
    await makeQueue();
    machine.damageQueue();
    const { output, code } = await machine.result(
      nesting('echo $MENISK_JOB; "$0" run -- /bin/echo nested'),
    );
    expect([output, code]).toEqual([`${BESIDE_JOB}\nnested\n`, 0]);
  });

  test("a job inside the command beside it starts beside once the queue is put right and full", async () => {
    await makeQueue();
    machine.damageQueue();
    const outer = nestsOnGo("outer", "--cost", ALL);
    await started("outer");
    repair();
    const full = run(gated("full"), "--cost", ALL);
    await started("full");
    open("go");
    const { output, errors, code } = await machine.result(outer);
    expect([output, code]).toEqual(["nested\n", 0]);
    expect(errors).toContain(`its parent is beside the queue, ${BESIDE}`);
    open("full");
    expect((await machine.result(full)).code).toBe(0);
  });

  test("a job inside a job of the queue starts, though another holds the place", async () => {
    const parent = nestsOnGo("parent");
    await started("parent");
    machine.damageQueue();
    const holder = run(gated("holder"));
    await started("holder");
    open("go");
    const { output, code } = await machine.result(parent);
    expect([output, code]).toEqual(["nested\n", 0]);
    expect(machine.logged()).not.toContain("end holder");
    open("holder");
    expect((await machine.result(holder)).code).toBe(0);
  });
});

describe.skipIf(process.getuid?.() === 0)("a folder that nothing can be written in", () => {
  test("made so while a job runs: those that arrive run one at a time beside it", async () => {
    const holder = run(gated("holder"));
    await started("holder");
    chmodSync(folder, 0o500);
    await oneAtATime(THREE.map((name) => run(span(name))));
    expect(machine.logged()).not.toContain("end holder");
    open("holder");
    expect((await machine.result(holder)).code).toBe(0);
  });

  test("with no key: the jobs whose key cannot be made run one at a time", async () => {
    chmodSync(folder, 0o500);
    await oneAtATime(THREE.map((name) => run(["env", "NODE_ENV=fake", ...span(name)])));
  });
});

test("a folder that is not there and cannot be made gives no place: commands start", async () => {
  rmSync(folder, { recursive: true });
  symlinkSync(join(machine.home, "unplugged", "menisk"), folder);
  const first = run(gated("first"));
  await started("first");
  expect((await machine.result(run(["/bin/echo", "second"]))).output).toBe("second\n");
  open("first");
  expect((await machine.result(first)).code).toBe(0);
});

test("a system that cannot be read starts at once, though the place is held", async () => {
  expect(system.placeBeside(folder).take()).toBe("taken");
  const unsupported = join(import.meta.dir, "unsupported-system.ts");
  const { output, code } = await machine.result(
    machine.start([
      process.execPath,
      "--preload",
      unsupported,
      MAIN,
      "run",
      "--",
      "/bin/echo",
      "x",
    ]),
  );
  expect([output, code]).toEqual(["x\n", 0]);
});
