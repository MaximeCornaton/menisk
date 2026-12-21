import type { Hardware } from "../../src/domain/machine.ts";
import { arrive } from "../arrival.ts";
import { find, heading, make, offer, whileSeen, writeText } from "../dom.ts";
import { hueOf } from "../draw/cube.ts";
import type { Rendering } from "../lifetime.ts";
import { BIG, cubesIn, SHARE_OF_BIG, SMALL } from "../measured.ts";
import type { Job } from "../queue.ts";
import { simulate, type Work } from "../simulation.ts";
import type { Words } from "../text/words.ts";
import { VISITOR } from "../visitor.ts";
import { drawBalance } from "./balance.ts";

const KNOWN: Hardware[] = [
  { memory: 8, cores: 8 },
  { memory: 16, cores: 10 },
  { memory: 24, cores: 12 },
  { memory: 48, cores: 14 },
  { memory: 64, cores: 16 },
];

/** Commands that never stop coming: when one ends, its agent sends the next. */
const WORK: Work[] = [
  ["a", ["build", "eslint"]],
  ["b", ["tsc", "jest"]],
  ["c", ["jest", "vitest", "tsc"]],
  ["d", ["vitest", "build"]],
  ["e", ["eslint", "tsc"]],
  ["f", ["tsc", "vitest", "eslint"]],
];
/** Times faster than life. */
const SPEED = 14;

/** The usual sizes, and the reader's own computer among them when its size is not one of them. */
const MACHINES = KNOWN.some(({ memory }) => memory === VISITOR.memory)
  ? KNOWN.map((known) =>
      known.memory === VISITOR.memory ? { ...known, cores: VISITOR.cores } : known,
    )
  : [...KNOWN, VISITOR].sort((a, b) => a.memory - b.memory);
let chosen = MACHINES.findIndex(({ memory }) => memory === VISITOR.memory);

export function showMemory(words: Words, rendering: Rendering): void {
  const { title, lead, big, few, part, choose } = words.memory;
  const side = (count: number, what: string, share: number) =>
    make("p", make("b", `${count} ${what}`), `${words.percent(share)} ${part}`);
  const picker = make("div.choice");
  picker.setAttribute("role", "group");
  picker.setAttribute("aria-label", choose);
  const machine = make("div.machine");
  const balance = drawBalance();
  find("memory").replaceChildren(
    make(
      "div.page",
      heading(title, lead),
      make(
        "div.balance",
        balance.svg,
        make(
          "div.sides",
          side(cubesIn(BIG), big, SHARE_OF_BIG),
          side(cubesIn(SMALL), few, 1 - SHARE_OF_BIG),
        ),
      ),
      picker,
      machine,
    ),
  );
  arrive(balance.arrival, rendering, true);
  let live: (elapsed: number) => void = () => {};
  const labels = MACHINES.map(({ memory }) => words.gigabytes(memory));
  offer(picker, labels, chosen, (index) => {
    chosen = index;
    const hardware = MACHINES[index];
    if (hardware) live = run(hardware, words, machine);
  });
  whileSeen(machine, (elapsed) => live(elapsed), rendering.life);
}

/** Puts one machine at work. Returns what lets its time pass. */
function run(hardware: Hardware, words: Words, box: HTMLElement): (elapsed: number) => void {
  const { memory: text, gigabytes } = words;
  const simulation = simulate(hardware, WORK, 1);
  const { large, small } = simulation.capacity;
  const system = hardware.memory - large.memory - small.memory;
  simulation.advance(1);

  const jobs = make("div.jobs");
  const bar = make("div.memory-bar", jobs, make("i.small-share"), make("i.system-share"));
  bar.style.setProperty("--cells", String(hardware.memory));
  const now = make("p.now");
  const shares = make(
    "dl",
    share(gigabytes(large.memory), text.large),
    share(gigabytes(small.memory), text.small),
    share(gigabytes(system), text.system),
  );
  box.style.setProperty("--shares", `${large.memory}fr ${small.memory}fr ${system}fr`);
  box.replaceChildren(now, bar, shares);

  const parts = new Map<number, HTMLElement>();
  const paint = () => {
    const jobsThat = (state: string) =>
      simulation.agents.filter((agent) => agent.state === state).map(({ job }) => job);
    const running = jobsThat("running").sort((a, b) => a.id - b.id);
    const waiting = jobsThat("waiting").length;
    fill(jobs, parts, running, large.memory);
    const said = `${text.run(running.length)}, ${text.wait(waiting)}.`;
    writeText(now, said);
  };
  paint();
  return (elapsed) => {
    simulation.advance((elapsed / 1000) * SPEED);
    paint();
  };
}

/** Each command that runs takes its part of the bar: it opens when it starts and closes when it ends. */
function fill(
  box: HTMLElement,
  parts: Map<number, HTMLElement>,
  running: Job[],
  memory: number,
): void {
  for (const { id, command, cost } of running) {
    if (parts.has(id)) continue;
    const part = make("i", make("span", command));
    part.style.setProperty("--part", `${(cost / memory) * 100}%`);
    part.style.background = hueOf(command);
    parts.set(id, part);
    box.append(part);
  }
  const still = new Set(running.map(({ id }) => id));
  for (const [id, part] of parts) {
    if (still.has(id)) continue;
    parts.delete(id);
    part.classList.add("ended");
    // It goes once its closing (page.css, `.jobs .ended`) is over, however long the theme makes it: told by the page,
    // never asked of it. These frames run only for who accepts movement, so the closing always moves.
    const gone = (event: TransitionEvent) => {
      if (event.target === part) part.remove();
    };
    part.addEventListener("transitionend", gone);
    part.addEventListener("transitioncancel", gone);
  }
}

function share(amount: string, what: string): HTMLElement {
  return make("div.measure", make("dt.figure", amount), make("dd", what));
}
