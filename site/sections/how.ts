import { laneBlocks, type ShownLane } from "../../src/cli/lane-blocks.ts";
import { ownLine } from "../../src/cli/terminal/agent-line.ts";
import type { Block, Inline } from "../../src/cli/terminal/blocks.ts";
import { inline, projectNames } from "../../src/cli/terminal/values.ts";
import { placeWords } from "../../src/cli/wait-line.ts";
import { MENISK } from "../../src/domain/project.ts";
import { LANES, type Lane, placesIn } from "../../src/domain/queue.ts";
import { queuedCaller } from "../../src/domain/queued-form.ts";
import { SECOND } from "../../src/domain/units.ts";
import { cubeAlone, hueOf, sideOf, TYPED } from "../draw/cube.ts";
import { drawWater } from "../draw/water.ts";
import { comeIn, land } from "../kit/coming.ts";
import { find, heading, make, terminal, whileSeen } from "../kit/dom.ts";
import { page, type Rendering } from "../kit/lifetime.ts";
import { type Job, memoryOf } from "../queue.ts";
import { MORE } from "../shown.ts";
import { type Agent, advanceByFrame, jobsThat, simulate, usedBy } from "../simulation.ts";
import type { Words } from "../text/words.ts";
import { VISITOR } from "../visitor.ts";

/** What each step of the path shows, live: the newest command, from its agent to its run. */
const PICTURES = ["asks", "sent", "weighed", "waits", "enters"];
/** The agents live this many times faster than the reader. */
const SPEED = 8;

/** Seconds lived before the page opens: some run, some wait. */
const OPENS_AT = 234;

/** The command that takes the most room in the window of an agent. */
const LONGEST_TYPED = Object.values(TYPED).reduce((longest, typed) =>
  typed.length > longest.length ? typed : longest,
);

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
  const places = new Map(
    LANES.flatMap((lane) => {
      const placed = placesIn(jobsThat(agents, "waiting"), lane);
      return placed.map(({ job, place }) => [job, { place, of: placed.length, lane }] as const);
    }),
  );
  show(
    ".agents",
    ...agents.map((agent, index) => agentWindow(agent, index, places.get(agent.job), words)),
  );
  const placeOf = (agent: Agent) => places.get(agent.job)?.place ?? 0;
  show(".over", queueWindow(agents, placeOf, words));

  // The same moment again, told step by step: what is new in a picture lands in it.
  const picture = (place: string, content: HTMLElement) => {
    if (show(place, content).length === 0) return;
    land(life, find("how").querySelectorAll(`${place} svg, ${place} .chip`));
  };
  const newest = agents.map(({ job }) => job).sort((a, b) => b.id - a.id)[0];
  const running = jobsThat(agents, "running");
  const waiting = jobsThat(agents, "waiting");
  if (newest) {
    const typed = TYPED[newest.command];
    picture(".asks", make("div.chip", make("code", typed)));
    picture(
      ".sent",
      make("div.chip.dark", make("code", queuedCaller(MENISK)), make("code", typed)),
    );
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
  waits: Parameters<typeof placeWords>[0] | undefined,
  words: Words,
): HTMLElement {
  const waitsAs = (at: Parameters<typeof placeWords>[0]) =>
    ownLine([...placeWords(at), ", ", MORE]);
  const says = waits
    ? waitsAs(waits)
    : state === "running"
      ? `Running\u2026 ${clock(since)}`
      : words.how.done;
  const calls = (command: string) => [make("b", "Bash"), `(${queuedCaller(MENISK)} ${command})`];
  const call = make(
    "p.kept",
    make("span", ...calls(TYPED[job.command])),
    make("span.room", ...calls(LONGEST_TYPED)),
  );
  // The longest of what it says: last in the longest line of the lane with the longest name.
  const last = simulation.agents.length;
  const longest = waitsAs({ place: last, of: last, lane: "large" });
  const said = make("p.says.kept", make("span", says), make("span.room", longest));
  const window = terminal(agentName(words, index), folder, call, said);
  window.classList.add(state);
  window.append(cubeAlone(job.command, 33 * Math.sqrt(job.cost), true));
  return window;
}

const agentName = ({ how }: Words, index: number) => `${how.agent} ${index + 1}`;

/** A lane as `menisk status` reads it, and the agents behind the rows of its table, in the same order. */
function laneOfAgents(
  lane: Lane,
  agents: readonly Agent[],
  placeOf: (agent: Agent) => number,
): { shown: ShownLane; rows: Agent[] } {
  const inState = (state: Agent["state"]) =>
    agents.filter((agent) => agent.state === state && agent.job.lane === lane);
  const running = inState("running").sort((one, other) => one.job.id - other.job.id);
  const waiting = inState("waiting").sort((one, other) => placeOf(one) - placeOf(other));
  const told = ({ folder, job }: Agent) => ({
    session: job.session,
    folder,
    line: TYPED[job.command],
    estimate: job.cost,
  });
  return {
    shown: {
      lane,
      running: running.map((agent) => ({
        ...told(agent),
        ...usedBy(agent.job),
        ran: agent.since * SECOND,
      })),
      waiting: waiting.map((agent) => ({
        ...told(agent),
        waited: agent.waited * SECOND,
        place: placeOf(agent),
        priority: agent.job.priority,
      })),
    },
    rows: [...running, ...waiting],
  };
}

/** The window of `menisk status`: what the program prints of each lane, drawn as HTML. */
function queueWindow(
  agents: readonly Agent[],
  placeOf: (agent: Agent) => number,
  words: Words,
): HTMLElement {
  const { capacity } = simulation;
  const names = new Map(agents.map(({ job }, index) => [job.session, agentName(words, index)]));
  const drawnOf = (them: readonly Agent[]) =>
    LANES.flatMap((lane) => {
      const { shown, rows } = laneOfAgents(lane, them, placeOf);
      const blocks = laneBlocks(shown, { capacity, pressure: "normal" }, names);
      const written = writerOf(blocks);
      return blocks.map((block) => blockDrawn(block, rows, written));
    });
  // The queue at its fullest: every agent has its row. The jobs are those of the moment: they are all of the large lane,
  // so the lanes drawn are always the same.
  const fullest = agents.map((agent) => ({ ...agent, state: "running" as const }));
  const lanes = make(
    "div.kept",
    make("div", ...drawnOf(agents)),
    make("div.room", ...drawnOf(fullest)),
  );
  const window = terminal(words.how.queue, "menisk status", lanes);
  window.classList.add("dark");
  return window;
}

/** Writes the values of a lane as the program does for a person, without colours. */
function writerOf(blocks: readonly Block[]): (parts: Inline) => string {
  const context = {
    columns: Number.POSITIVE_INFINITY,
    color: false,
    unicode: true,
    home: "",
    project: projectNames(blocks),
  };
  return (parts) => inline(parts, "person", context);
}

/** A block of a lane (lane-blocks.ts) as HTML. Its cells say which of the columns they are of give way. */
function blockDrawn(
  block: Block,
  rows: readonly Agent[],
  written: (parts: Inline) => string,
): HTMLElement {
  if (block.kind === "section")
    return make("p", make("b", block.title), ` ${written(block.aside)}`);
  if (block.kind !== "table") throw new Error(`a lane holds no ${block.kind} on the page`);
  const { columns } = block;
  /** A cell of the column at `at`, marked when a narrow window does without it. */
  const cell = (tag: "th" | "td", at: number, ...content: (Node | string)[]) => {
    const spare = columns[at]?.drop === undefined ? "" : ".spare";
    const flex = columns[at]?.flex ? ".flex" : "";
    return make(`${tag}${spare}${flex}`, ...content);
  };
  const head = make("tr", ...columns.map((column, at) => cell("th", at, column.head)));
  const lines = block.rows.map((values, index) => {
    const agent = rows[index];
    const cells = values.map((value, at) =>
      value.t === "command" && agent
        ? cell("td", at, cubeAlone(agent.job.command, 15, false), written([value]))
        : cell("td", at, written([value])),
    );
    const line = make("tr", ...cells);
    if (agent) line.classList.add(agent.state);
    return line;
  });
  return make("table.rows", make("thead", head), make("tbody", ...lines));
}

const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
