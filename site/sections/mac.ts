import { type Capacity, capacityOf, type Hardware } from "../../src/domain/machine.ts";
import { admit, inLane, laneOf, type WaitingJob } from "../../src/domain/queue.ts";
import { find, make, offer } from "../dom.ts";
import { type Command, cubeAlone, hueOf, MEMORY, sideOf } from "../draw/cube.ts";
import { ink } from "../draw/svg.ts";
import type { Words } from "../text/words.ts";

const MACS: Hardware[] = [
  { memory: 8, cores: 8 },
  { memory: 16, cores: 10 },
  { memory: 24, cores: 12 },
  { memory: 48, cores: 14 },
  { memory: 64, cores: 16 },
];

/** Commands that arrive together. */
const ARRIVING: Command[] = ["build", "tsc", "jest", "vitest", "eslint"];

let chosen = 1;

export function showMac(words: Words): void {
  const { title, lead, choose } = words.mac;
  const picker = make("div.choice");
  picker.setAttribute("role", "group");
  picker.setAttribute("aria-label", choose);
  const result = make("div");
  result.setAttribute("aria-live", "polite");
  find("mac").replaceChildren(
    make(
      "div.page",
      make("div.split", make("h2", title), make("div", make("p.lead", lead), picker)),
      result,
    ),
  );
  const labels = MACS.map(({ memory }) => words.gigabytes(memory));
  offer(picker, labels, chosen, (index) => {
    chosen = index;
    const mac = MACS[index];
    if (mac) result.replaceChildren(...describe(mac, words));
  });
}

interface Arrived extends WaitingJob {
  command: Command;
}

/** The queue itself, not a copy of its rules: what Menisk would start when these arrive together. */
export function start(capacity: Capacity): { running: Arrived[]; waiting: Arrived[] } {
  const running: Arrived[] = [];
  let waiting = ARRIVING.map((command, id) => ({
    id,
    command,
    cost: MEMORY[command],
    lane: laneOf(MEMORY[command], capacity),
    session: id,
    priority: false,
    queuedAt: id,
    servedAt: null,
  }));
  for (;;) {
    const next = admit(waiting, running, { capacity, pressure: "normal" });
    if (!next) return { running, waiting };
    running.push(next);
    waiting = waiting.filter((job) => job !== next);
  }
}

function describe(mac: Hardware, words: Words): HTMLElement[] {
  const { mac: text, gigabytes } = words;
  const capacity = capacityOf(mac);
  const { large, small, threads } = capacity;
  const system = mac.memory - large.memory - small.memory;
  const { running, waiting } = start(capacity);
  const used = inLane(running, "large").reduce((sum, job) => sum + job.cost, 0);
  const next = waiting[0];
  const why = !next
    ? ""
    : used + next.cost > large.memory
      ? text.noMemory(next.command)
      : text.noCore(mac.cores);

  return [
    laptop(
      squares(mac.memory, [
        [system, ink("deep")],
        [small.memory, ink("glass-3")],
        ...running.map((job): Part => [job.cost, hueOf(job.command)]),
        [large.memory - used, ink("free")],
      ]),
      make(
        "dl",
        fact(gigabytes(system), text.system, "deep"),
        fact(gigabytes(small.memory), text.small, "glass-3"),
        fact(gigabytes(large.memory), text.large(large.jobs, threads), "ink"),
      ),
    ),
    make(
      "div.queue",
      group(text.start(running.length), running),
      group(text.wait(waiting.length), waiting, why),
    ),
  ];
}

/** The Mac: what it holds is on its screen. */
function laptop(...content: HTMLElement[]): HTMLElement {
  return make("div.laptop", make("div.screen", ...content), make("div.base"));
}

/** GB, and their colour. */
type Part = [memory: number, colour: string];

/** One square for each GB, filled in order: a part ends inside a square when it must. */
function squares(memory: number, parts: Part[]): HTMLElement {
  const box = make("div.squares");
  for (let square = 0; square < memory; square++) {
    const stops: string[] = [];
    let from = 0;
    for (const [size, colour] of parts) {
      const to = from + size;
      if (to > square && from < square + 1) {
        const edges = [from, to].map((at) => `${Math.min(1, Math.max(0, at - square)) * 100}%`);
        stops.push(`${colour} ${edges.join(" ")}`);
      }
      from = to;
    }
    const one = make("i");
    one.style.setProperty("--fill", `linear-gradient(90deg, ${stops.join(", ")})`);
    box.append(one);
  }
  return box;
}

function group(title: string, jobs: Arrived[], why = ""): HTMLElement {
  const cubes = jobs.map(({ command, cost }) => cubeAlone(command, sideOf(cost), true));
  return make("div", make("h3", title), make("p.small", why), make("div.cubes", ...cubes));
}

function fact(amount: string, what: string, colour: string): HTMLElement {
  const box = make("div.measure", make("dt.figure", amount), make("dd", what));
  box.style.setProperty("--mark", ink(colour));
  return box;
}
