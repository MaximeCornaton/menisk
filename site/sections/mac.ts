import { capacityOf, type Hardware } from "../../src/domain/machine.ts";
import { find, heading, make, offer } from "../dom.ts";
import { type Command, cubeAlone, hueOf, MEMORY, sideOf } from "../draw/cube.ts";
import { ink } from "../draw/svg.ts";
import { type Job, jobOf, memoryOf, startTogether } from "../queue.ts";
import type { Words } from "../text/words.ts";
import { memoryOfVisitor } from "../visitor.ts";

const MACS: Hardware[] = [
  { memory: 8, cores: 8 },
  { memory: 16, cores: 10 },
  { memory: 24, cores: 12 },
  { memory: 48, cores: 14 },
  { memory: 64, cores: 16 },
];

/** Commands that arrive together. */
const ARRIVING: Command[] = ["build", "tsc", "jest", "vitest", "eslint"];

/** On the screen of the Mac, cubes are smaller than on the page. */
const ON_SCREEN = 0.72;

const mine = memoryOfVisitor();
let chosen = MACS.findLastIndex(({ memory }) => memory <= mine);

export function showMac(words: Words): void {
  const { title, lead, choose } = words.mac;
  const picker = make("div.choice");
  picker.setAttribute("role", "group");
  picker.setAttribute("aria-label", choose);
  const screen = make("div.screen.night");
  screen.setAttribute("aria-live", "polite");
  find("mac").replaceChildren(
    make("div.page", heading(title, lead, picker), make("div.laptop", screen, make("div.base"))),
  );
  const labels = MACS.map(({ memory }) => words.gigabytes(memory));
  offer(picker, labels, chosen, (index) => {
    chosen = index;
    const mac = MACS[index];
    if (mac) screen.replaceChildren(...describe(mac, words));
  });
}

function describe(mac: Hardware, words: Words): HTMLElement[] {
  const { mac: text, gigabytes } = words;
  const capacity = capacityOf(mac);
  const { large, small } = capacity;
  const system = mac.memory - large.memory - small.memory;
  const arrived = ARRIVING.map((command, id) => jobOf(command, MEMORY[command], id, capacity));
  const { running, waiting } = startTogether(arrived, capacity);
  const used = memoryOf(running);
  const next = waiting[0];
  const why = !next
    ? ""
    : used + next.cost > large.memory
      ? text.noMemory(next.command)
      : text.noCore(mac.cores);

  return [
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
      fact(gigabytes(large.memory), text.large(large.jobs), "ink"),
    ),
    make(
      "div.queue",
      group(text.start(running.length), running),
      group(text.wait(waiting.length), waiting, why),
    ),
  ];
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
    one.style.setProperty("--turn", String(square));
    one.style.setProperty("--fill", `linear-gradient(90deg, ${stops.join(", ")})`);
    box.append(one);
  }
  return box;
}

function group(title: string, jobs: Job[], why = ""): HTMLElement {
  const cubes = jobs.map(({ command, cost }) => cubeAlone(command, sideOf(cost) * ON_SCREEN, true));
  cubes.forEach((cube, turn) => {
    cube.style.setProperty("--turn", String(turn));
  });
  return make("div", make("div.cubes", ...cubes), make("b", title), make("p.small", why));
}

function fact(amount: string, what: string, colour: string): HTMLElement {
  const box = make("div.measure", make("dt.figure", amount), make("dd", what));
  box.style.setProperty("--mark", ink(colour));
  return box;
}
