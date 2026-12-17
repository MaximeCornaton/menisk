import { inOrder } from "../../src/domain/queue.ts";
import { find, make, terminal, whileSeen } from "../dom.ts";
import { type Command, cubeAlone } from "../draw/cube.ts";
import { drawMeniscus } from "../draw/meniscus.ts";
import { type Agent, simulate } from "../simulation.ts";
import type { Words } from "../text/words.ts";

/** What an agent types for each command. */
const TYPED: Record<Command, string> = {
  build: "npm run build",
  tsc: "npx tsc --noEmit",
  vitest: "npx vitest run",
  jest: "npx jest",
  eslint: "npx eslint .",
};
/** The agents live this many times faster than the reader. */
const SPEED = 8;

/** Seconds lived before the page opens: some run, some wait. */
const OPENS_AT = 234;

const simulation = simulate({ memory: 16, cores: 10 });
// The page opens on agents already at work.
simulation.advance(OPENS_AT);
let words: Words | undefined;

export function showHow(spoken: Words): void {
  words = spoken;
  const { title, lead, steps, note } = words.how;
  const stage = make(
    "div.stage",
    make("div.sea", drawMeniscus()),
    make("div.agents"),
    make("div.queue-window"),
  );
  find("how").replaceChildren(
    make(
      "div.page",
      make("div.split", make("h2", title), make("p.lead", lead)),
      stage,
      make("p.small.note", note),
      make(
        "ol",
        ...steps.map(([name = "", what = ""]) => make("li", make("h3", name), make("p", what))),
      ),
    ),
  );
  refresh();
}

whileSeen(find("how"), (elapsed) => {
  simulation.advance((elapsed / 1000) * SPEED);
  refresh();
});

function refresh(): void {
  const { agents } = simulation;
  const waiting = inOrder(agents.filter(({ state }) => state === "waiting").map(({ job }) => job));
  const places = new Map(waiting.map((job, index) => [job, index + 1]));
  const placeOf = (agent: Agent) => places.get(agent.job) ?? 0;
  show(".agents", ...agents.map((agent) => agentWindow(agent, placeOf(agent))));
  show(
    ".queue-window",
    queueWindow(
      agents
        .filter(({ state }) => state !== "thinking")
        .sort((a, b) => placeOf(a) - placeOf(b) || a.job.id - b.job.id),
    ),
  );
}

/** Puts the new content in, and only when it says something else: the page stays still otherwise. */
function show(place: string, ...content: HTMLElement[]): void {
  const box = find("how").querySelector(place);
  content.forEach((fresh, index) => {
    const old = box?.children[index];
    if (!old) box?.append(fresh);
    else if (old.outerHTML !== fresh.outerHTML) old.replaceWith(fresh);
  });
}

function agentWindow({ folder, state, since, job }: Agent, place: number): HTMLElement {
  const says =
    state === "waiting"
      ? `menisk: waiting with the large jobs, place ${place}`
      : state === "running"
        ? `Running\u2026 ${clock(since)}`
        : (words?.how.done ?? "");
  const call = make("p", make("b", "Bash"), `(menisk run -- ${TYPED[job.command]})`);
  const window = terminal(`claude  ${folder}`, call, make("p.says", says));
  window.classList.add(state);
  window.append(cubeAlone(job.command, 33 * Math.sqrt(job.cost), true));
  return window;
}

/** What `menisk status` prints. */
function queueWindow(agents: Agent[]): HTMLElement {
  const { jobs, memory } = simulation.capacity.large;
  const head = make(
    "tr",
    ...["", "RAN", "WAITED", "NEEDS", "COMMAND"].map((name) => make("th", name)),
  );
  const rows = agents.map(({ state, since, waited, job, folder }) => {
    const command = make("td", cubeAlone(job.command, 15, false), TYPED[job.command]);
    command.append(make("span", ` [${folder}]`));
    const runs = state === "running";
    const cells = [runs ? "RUN" : "WAIT", runs ? clock(since) : "", clock(waited)];
    const row = make("tr", ...cells.map((cell) => make("td", cell)));
    row.classList.add(state);
    row.append(make("td", `${job.cost.toFixed(1)} GB`), command);
    return row;
  });
  const window = terminal(
    "menisk status",
    make("p", `large jobs, ${jobs} at once, ${memory.toFixed(1)} GB together`),
    make("table", make("thead", head), make("tbody", ...rows)),
  );
  window.classList.add("dark");
  return window;
}

const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
