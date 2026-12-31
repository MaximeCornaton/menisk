import type { Hardware } from "../../src/domain/machine.ts";
import { hueOf } from "../draw/cube.ts";
import { arrive } from "../kit/arrival.ts";
import { comeIn, widen } from "../kit/coming.ts";
import { find, heading, make, offer, whileSeen, writeText } from "../kit/dom.ts";
import type { Rendering } from "../kit/lifetime.ts";
import type { Job } from "../queue.ts";
import { advanceByFrame, jobsThat, simulate, type Work } from "../simulation.ts";
import { measuredNote, memoryTitle, sidesOf } from "../text/measures.ts";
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
  const { lead, part, choose } = words.memory;
  const picker = make("div.choice.scripted");
  picker.setAttribute("role", "group");
  picker.setAttribute("aria-label", choose);
  const machine = make("div.machine");
  const balance = drawBalance();
  const opening = heading(memoryTitle(words), lead);
  const [one, other] = sidesOf(words).map(({ cubes, share }) =>
    make("p", make("b", cubes), `${share} ${part}`),
  );
  if (!one || !other) throw new Error("a balance has two sides");
  const weighed = make("div.balance", balance.svg, make("div.sides", one, other));
  const measured = make("p.small.note", measuredNote(words));
  find("memory").replaceChildren(make("div.page", opening, weighed, measured, picker, machine));
  for (const block of [opening, measured, picker, machine]) comeIn(rendering, block);
  comeIn(rendering, weighed, [
    [balance.svg, "below"],
    [one, "left"],
    [other, "right"],
  ]);
  arrive(balance.arrival, rendering, true);
  let live: (elapsed: number) => void = () => {};
  const labels = MACHINES.map(({ memory }) => words.gigabytes(memory));
  const putToWork = (index: number, pressed: boolean) => {
    chosen = index;
    const hardware = MACHINES[index];
    if (hardware) live = run(hardware, words, machine, rendering.life, pressed);
  };
  offer(picker, labels, chosen, (index) => putToWork(index, true));
  putToWork(chosen, false);
  whileSeen(machine, (elapsed) => live(elapsed), rendering.life);
}

/** Puts one machine at work: its first commands widen in its bar if the reader `pressed` for it, else they are drawn with
    the page. Returns what lets its time pass. */
function run(
  hardware: Hardware,
  words: Words,
  box: HTMLElement,
  life: AbortSignal,
  pressed: boolean,
): (elapsed: number) => void {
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
  const paint = (widens: boolean) => {
    const running = jobsThat(simulation.agents, "running").sort((a, b) => a.id - b.id);
    const waiting = jobsThat(simulation.agents, "waiting").length;
    const started = fill(jobs, parts, running, large.memory);
    if (widens) widen(life, started);
    const said = `${text.run(running.length)}, ${text.wait(waiting)}.`;
    writeText(now, said);
  };
  paint(pressed);
  return (elapsed) => {
    advanceByFrame(simulation, elapsed, SPEED);
    paint(true);
  };
}

/** Each command that runs takes its part of the bar, which closes when it ends. Returns the parts of those that start. */
function fill(
  box: HTMLElement,
  parts: Map<number, HTMLElement>,
  running: Job[],
  memory: number,
): HTMLElement[] {
  const started = running.filter(({ id }) => !parts.has(id));
  const added = started.map(({ id, command, cost }) => {
    const part = make("i", make("span", command));
    part.style.setProperty("--part", `${(cost / memory) * 100}%`);
    part.style.background = hueOf(command);
    parts.set(id, part);
    box.append(part);
    return part;
  });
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
  return added;
}

function share(amount: string, what: string): HTMLElement {
  return make("div.measure", make("dt.figure", amount), make("dd", what));
}
