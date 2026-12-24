import { afterEach, beforeEach, expect, test } from "bun:test";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { until } from "../until.ts";
import { MAIN, TestMachine } from "./machine.ts";

/** GB of every job here: more than any machine has, so that the second waits and is refused. */
const WHOLE_LANE = 1000;
const RULES = [
  { class: "form", why: "w", match: ".", cost: WHOLE_LANE, timeout: 5, cached: false },
];
/** In every secret of this test, and in nothing else. */
const MARKER = "fake-refused-secret";

let machine: TestMachine;
beforeEach(() => {
  machine = new TestMachine(RULES);
});
afterEach(() => machine.stop());

/** A job of the command line that differs from the others by its secret alone. */
const job = (secret: string) =>
  machine.start([MAIN, "run", "--", "env", `API_TOKEN=${MARKER}-${secret}`, "sleep", "600"]);

const refused = () => machine.rows<{ id: string }>("select command_id as id from refused_head");
const waiting = () => machine.rows("select id from job where started_at is null");

test("what is written and shown of a refused job holds no secret, and two secrets stay two command lines", async () => {
  machine.start([MAIN, "run", "--", "sleep", "600"]);
  await until(async () => (await machine.status()).lanes.some((lane) => lane.running.length > 0));
  const first = job("0001");
  await until(() => refused().length === 1);
  const second = job("0002");
  await until(() => waiting().length === 2);
  // The first leaves: the second is now the head, and is refused under its own key.
  first.kill("SIGTERM");
  const said = [(await machine.result(first)).errors];
  await until(() => refused().length === 2);

  expect(new Set(refused().map(({ id }) => id)).size).toBe(2);
  for (const args of [["status"], ["status", "--json"], ["history"], ["history", "--json"]])
    said.push((await machine.result(machine.menisk(...args))).output);
  // The screen of the countdown, which names a job by its class.
  const live = machine.onScreen(["status", "--live"]);
  let screen = "";
  void (async () => {
    for await (const chunk of live.stdout) screen += new TextDecoder().decode(chunk);
  })();
  await until(() => screen.includes("smaller jobs may pass it"));
  const files = readdirSync(machine.home, { recursive: true, withFileTypes: true }).filter(
    (entry) => entry.isFile(),
  );
  const holding = files
    .map((file) => join(file.parentPath, file.name))
    .filter((path) => readFileSync(path).includes(MARKER));
  second.kill("SIGTERM");
  said.push((await machine.result(second)).errors, screen);

  expect(holding).toEqual([]);
  expect(said.filter((text) => text.includes(MARKER))).toEqual([]);
  // Nor what is hidden of it: the row may outlive the job, whoever wrote its line.
  expect(refused().filter(({ id }) => !/^[0-9a-f]{64}$/.test(id))).toEqual([]);
  // What the status shows of the line: its value hidden, its name kept.
  expect(said.some((text) => text.includes("API_TOKEN=#"))).toBeTrue();
});

test.each([
  ["in the queue", () => {}],
  [
    "beside the queue",
    () => writeFileSync(join(machine.home, ".menisk", "queue.db"), "not a database"),
  ],
])("a command that is stopped is named with its secret hidden, %s", async (_where, prepare) => {
  prepare();
  const command = ["sh", "-c", `sleep 60; # token=${MARKER}`];
  const run = machine.start([MAIN, "run", "--timeout", "0.01", "--", ...command]);
  const { code, errors } = await machine.result(run);
  expect(code).toBe(124);
  expect(errors).toContain("sleep 60; # token=#");
  expect(errors).not.toContain(MARKER);
});
