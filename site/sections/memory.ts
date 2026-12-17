import type { Hardware } from "../../src/domain/machine.ts";
import { find, heading, make, offer, whileSeen } from "../dom.ts";
import { hueOf } from "../draw/cube.ts";
import { type Job, memoryOf } from "../queue.ts";
import { simulate, type Work } from "../simulation.ts";
import type { Words } from "../text/words.ts";
import { VISITOR } from "../visitor.ts";
import { drawBalance } from "./balance.ts";

/** Of the memory, measured with the hundred commands of the balance. */
const PART_OF_BIG = 0.51;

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
/** Milliseconds, as long as the movement in page.css. */
const LEAVES_IN = 500;

/** The usual sizes, and the reader's own computer among them when its size is not one of them. */
const MACHINES = KNOWN.some(({ memory }) => memory === VISITOR.memory)
  ? KNOWN.map((known) =>
      known.memory === VISITOR.memory ? { ...known, cores: VISITOR.cores } : known,
    )
  : [...KNOWN, VISITOR].sort((a, b) => a.memory - b.memory);
let chosen = MACHINES.findIndex(({ memory }) => memory === VISITOR.memory);

export function showMemory(words: Words): void {
  const { title, lead, big, few, part, choose } = words.memory;
  const side = (count: number, what: string, share: number) =>
    make("p", make("b", `${count} ${what}`), `${words.percent(share)} ${part}`);
  const picker = make("div.choice");
  picker.setAttribute("role", "group");
  picker.setAttribute("aria-label", choose);
  const machine = make("div.machine");
  find("memory").replaceChildren(
    make(
      "div.page",
      heading(title, lead),
      make(
        "div.balance",
        drawBalance(),
        make("div.sides", side(5, big, PART_OF_BIG), side(95, few, 1 - PART_OF_BIG)),
      ),
      picker,
      machine,
    ),
  );
  let live: (elapsed: number) => void = () => {};
  const labels = MACHINES.map(({ memory }) => words.gigabytes(memory));
  offer(picker, labels, chosen, (index) => {
    chosen = index;
    const hardware = MACHINES[index];
    if (hardware) live = run(hardware, words, machine);
  });
  whileSeen(machine, (elapsed) => live(elapsed));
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
  const now = make("span");
  const shares = make(
    "dl",
    share(gigabytes(large.memory), text.large(large.jobs), now),
    share(gigabytes(small.memory), text.small),
    share(gigabytes(system), text.system),
  );
  box.style.setProperty("--shares", `${large.memory}fr ${small.memory}fr ${system}fr`);
  box.replaceChildren(bar, shares);

  const parts = new Map<number, HTMLElement>();
  const paint = () => {
    const jobsThat = (state: string) =>
      simulation.agents.filter((agent) => agent.state === state).map(({ job }) => job);
    const running = jobsThat("running").sort((a, b) => a.id - b.id);
    const waiting = jobsThat("waiting").length;
    fill(jobs, parts, running, large.memory);
    const used = `${gigabytes(memoryOf(running))} / ${gigabytes(large.memory)}`;
    now.textContent = `${text.run(running.length)}, ${text.wait(waiting)}. ${used}`;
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
  const ended = new Set(parts.keys());
  for (const { id, command, cost } of running) {
    ended.delete(id);
    if (parts.has(id)) continue;
    const part = make("i", make("span", command));
    part.style.setProperty("--part", `${(cost / memory) * 100}%`);
    part.style.background = hueOf(command);
    parts.set(id, part);
    box.append(part);
  }
  for (const id of ended) {
    const part = parts.get(id);
    parts.delete(id);
    part?.classList.add("ended");
    setTimeout(() => part?.remove(), LEAVES_IN);
  }
}

function share(amount: string, what: string, more: Node | string = ""): HTMLElement {
  return make("div.measure", make("dt.figure", amount), make("dd", what), make("dd", more));
}
