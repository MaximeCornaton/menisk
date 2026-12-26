import shown from "program:shown";
import { inOrder } from "../../src/domain/queue.ts";
import { type Command, cubeAlone, hueOf, sideOf } from "../draw/cube.ts";
import { drawWater } from "../draw/water.ts";
import { comeIn, comeUp } from "../kit/coming.ts";
import { find, heading, make, terminal, whileSeen } from "../kit/dom.ts";
import { page, type Rendering } from "../kit/lifetime.ts";
import { type Job, memoryOf } from "../queue.ts";
import { type Agent, advanceByFrame, simulate } from "../simulation.ts";
import type { Words } from "../text/words.ts";
import { VISITOR } from "../visitor.ts";

/** What an agent types for each command. */
const TYPED: Record<Command, string> = {
  build: "npm run build",
  tsc: "npx tsc --noEmit",
  vitest: "npx vitest run",
  jest: "npx jest",
  eslint: "npx eslint .",
};
/** What each step of the path shows, live: the newest command, from its agent to its run. */
const PICTURES = ["asks", "sent", "weighed", "waits", "enters"];
/** The agents live this many times faster than the reader. */
const SPEED = 8;

/** Seconds lived before the page opens: some run, some wait. */
const OPENS_AT = 234;

/** The reader's own computer, with four agents at work on it. */
const simulation = simulate(VISITOR);
// The page opens on agents already at work.
simulation.advance(OPENS_AT);
/** What the section is drawn with, and the moment of the simulation it shows: a frame that would show the same moment
    draws nothing. */
let drawn: { words: Words; life: AbortSignal; moment: string } | undefined;

export function showHow(words: Words, rendering: Rendering): void {
  const { title, lead, steps, note, path } = words.how;
  const sea = make("div.sea");
  const opening = heading(
    title,
    lead(words.machines[VISITOR.machine].one, words.gigabytes(VISITOR.memory)),
  );
  const [agents, queue] = [make("div.agents"), make("div.over")];
  const stage = make("div.stage", sea, agents, queue);
  const speed = make("p.small.note", note(words.count(SPEED)));
  const way = make("h3.path", path);
  const told = steps.map(([name = "", what = ""], index) =>
    make("li", make(`div.picture.${PICTURES[index]}`), make("h3", name), make("p", what)),
  );
  const list = make("ol.way", ...told);
  find("how").replaceChildren(make("div.page", opening, stage, speed, way, list));
  for (const part of [opening, speed, way]) comeIn(rendering, part);
  // The agents come down on the stage, and their queue rises to them.
  comeIn(rendering, stage, [
    [stage, "below"],
    [agents, "above"],
    [queue, "below"],
  ]);
  comeIn(
    rendering,
    list,
    told.map((step) => [step, "right"]),
  );
  drawWater(sea, rendering.life);
  // A new drawing has shown no moment yet.
  drawn = { words, life: rendering.life, moment: "" };
  refresh();
}

whileSeen(
  find("how"),
  (elapsed) => {
    advanceByFrame(simulation, elapsed, SPEED);
    refresh();
  },
  page.life,
);

/** What the section shows of the agents, in short: their states, their clocks to the second, their jobs. */
const momentOf = (agents: Agent[]) =>
  JSON.stringify(
    agents.map(({ state, since, waited, job, folder }) => [
      state,
      clock(since),
      clock(waited),
      job.id,
      folder,
    ]),
  );

function refresh(): void {
  if (!drawn) return;
  const { agents, capacity } = simulation;
  const moment = momentOf(agents);
  if (moment === drawn.moment) return;
  drawn.moment = moment;
  const { words, life } = drawn;
  const waiting = inOrder(agents.filter(({ state }) => state === "waiting").map(({ job }) => job));
  const places = new Map(waiting.map((job, index) => [job, index + 1]));
  const placeOf = (agent: Agent) => places.get(agent.job) ?? 0;
  show(
    ".agents",
    ...agents.map((agent, index) => agentWindow(agent, index, placeOf(agent), words)),
  );
  show(
    ".over",
    queueWindow(
      agents
        .filter(({ state }) => state !== "thinking")
        .sort((a, b) => placeOf(a) - placeOf(b) || a.job.id - b.job.id),
      agents,
      placeOf,
      words,
    ),
  );

  // The same moment again, told step by step: what is new in a picture lands in it.
  const picture = (place: string, content: HTMLElement) => {
    if (show(place, content).length === 0) return;
    comeUp(life, find("how").querySelectorAll(`${place} svg, ${place} .chip`), "near");
  };
  const newest = agents.map(({ job }) => job).sort((a, b) => b.id - a.id)[0];
  const running = agents.filter(({ state }) => state === "running").map(({ job }) => job);
  if (newest) {
    const typed = TYPED[newest.command];
    picture(".asks", make("div.chip", make("code", typed)));
    picture(".sent", make("div.chip.dark", make("code", "menisk run --"), make("code", typed)));
    const weight = make("span.measure", words.gigabytes(newest.cost));
    picture(".weighed", make("div", cubeAlone(newest.command, sideOf(newest.cost), true), weight));
  }
  picture(
    ".waits",
    waiting.length
      ? make("div", ...waiting.map(({ command, cost }) => cubeAlone(command, sideOf(cost), true)))
      : make("p.small", words.how.nobody),
  );
  picture(".enters", gauge(running, capacity.large.memory, words));
}

/** What the running commands take of the memory kept for the big ones. */
function gauge(running: Job[], memory: number, { gigabytes }: Words): HTMLElement {
  const parts = running.map(({ command, cost }) => {
    const part = make("i");
    part.style.width = `${(cost / memory) * 100}%`;
    part.style.background = hueOf(command);
    return part;
  });
  const amount = `${gigabytes(memoryOf(running))} / ${gigabytes(memory)}`;
  return make("div", make("div.gauge", ...parts), make("span.measure", amount));
}

/** Puts the new content in, and only when it says something else: the page stays still otherwise. Returns what took the
    place of something. */
function show(place: string, ...content: HTMLElement[]): HTMLElement[] {
  const box = find("how").querySelector(place);
  return content.filter((fresh, index) => {
    const old = box?.children[index];
    if (old && old.outerHTML === fresh.outerHTML) return false;
    if (old) old.replaceWith(fresh);
    else box?.append(fresh);
    return old !== undefined;
  });
}

function agentWindow(
  { folder, state, since, job }: Agent,
  index: number,
  place: number,
  words: Words,
): HTMLElement {
  const says =
    state === "waiting"
      ? `menisk: waiting with the large jobs, place ${place}`
      : state === "running"
        ? `Running\u2026 ${clock(since)}`
        : words.how.done;
  const call = make("p", make("b", "Bash"), `(menisk run -- ${TYPED[job.command]})`);
  const window = terminal(`${words.how.agent} ${index + 1}`, folder, call, make("p.says", says));
  window.classList.add(state);
  window.append(cubeAlone(job.command, 33 * Math.sqrt(job.cost), true));
  return window;
}

/**
 * The window of `menisk status`. Only the names of its columns, and which of them a narrow window does without, come
 * from the program: its title line, the state words, the times and the memory are drawn here by hand.
 */
function queueWindow(
  agents: Agent[],
  everyone: readonly Agent[],
  placeOf: (agent: Agent) => number,
  words: Words,
): HTMLElement {
  const { jobs, memory } = simulation.capacity.large;
  const columns = shown.statusColumns;
  /** A cell of the column at `at`, marked when a narrow window does without it. */
  const cell = (tag: "th" | "td", at: number, ...content: (Node | string)[]) =>
    make(columns[at]?.spare ? `${tag}.spare` : tag, ...content);
  const head = make("tr", ...columns.map(({ head }, at) => cell("th", at, head)));
  const rows = agents.map((agent) => {
    const { state, since, waited, job, folder } = agent;
    const runs = state === "running";
    const cells = [
      runs ? "running" : `waiting ${placeOf(agent)}`,
      clock(runs ? since : waited),
      `${runs ? "" : "~"}${job.cost.toFixed(1)} GB`,
      folder,
      `${words.how.agent} ${everyone.indexOf(agent) + 1}`,
    ];
    const command = [cubeAlone(job.command, 15, false), TYPED[job.command]];
    const row = make(
      "tr",
      ...cells.map((text, at) => cell("td", at, text)),
      cell("td", cells.length, ...command),
    );
    row.classList.add(state);
    return row;
  });
  const window = terminal(
    words.how.queue,
    "menisk status",
    make("p", `large jobs, ${jobs} at once, ${memory.toFixed(1)} GB together`),
    make("table.rows", make("thead", head), make("tbody", ...rows)),
  );
  window.classList.add("dark");
  return window;
}

const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
