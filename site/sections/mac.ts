import type { Hardware } from "../../src/domain/machine.ts";
import { inOrder } from "../../src/domain/queue.ts";
import { find, heading, make, offer, whileSeen } from "../dom.ts";
import { cubeAlone, hueOf, sideOf } from "../draw/cube.ts";
import { ink } from "../draw/svg.ts";
import { type Job, memoryOf } from "../queue.ts";
import { simulate, type Work } from "../simulation.ts";
import type { Words } from "../text/words.ts";
import { memoryOfVisitor } from "../visitor.ts";

const MACS: Hardware[] = [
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

/** On the screen of the Mac, cubes are smaller than on the page. */
const ON_SCREEN = 0.8;
/** Milliseconds, as long as the movement in page.css. */
const LEAVES_IN = 500;

const mine = memoryOfVisitor();
let chosen = MACS.findLastIndex(({ memory }) => memory <= mine);

export function showMac(words: Words): void {
  const { title, lead, choose } = words.mac;
  const picker = make("div.choice");
  picker.setAttribute("role", "group");
  picker.setAttribute("aria-label", choose);
  const screen = make("div.screen.night");
  find("mac").replaceChildren(
    make("div.page", heading(title, lead, picker), make("div.laptop", screen, make("div.base"))),
  );
  const labels = MACS.map(({ memory }) => words.gigabytes(memory));
  let live: (elapsed: number) => void = () => {};
  offer(picker, labels, chosen, (index) => {
    chosen = index;
    const mac = MACS[index];
    if (mac) live = run(mac, words, screen);
  });
  whileSeen(screen, (elapsed) => live(elapsed));
}

/** Puts one Mac at work on the screen. Returns what lets its time pass. */
function run(mac: Hardware, words: Words, screen: HTMLElement): (elapsed: number) => void {
  const { mac: text, gigabytes } = words;
  const simulation = simulate(mac, WORK, 1);
  const { large, small } = simulation.capacity;
  const system = mac.memory - large.memory - small.memory;
  simulation.advance(1);

  const memory = make("div.squares");
  const runs = make("b");
  const waits = make("b");
  const why = make("p.small");
  const line = make("div.line");
  screen.replaceChildren(
    memory,
    make(
      "dl",
      fact(gigabytes(system), text.system, "deep"),
      fact(gigabytes(small.memory), text.small, "glass-3"),
      fact(gigabytes(large.memory), text.large(large.jobs), "ink"),
    ),
    line,
    make("div.queue", make("div", runs), make("div", waits, why)),
  );

  const cubes = new Map<number, SVGSVGElement>();
  let told = "";
  function paint(): void {
    const jobsThat = (state: string) =>
      simulation.agents.filter((agent) => agent.state === state).map(({ job }) => job);
    const running = jobsThat("running").sort((a, b) => a.id - b.id);
    const waiting = inOrder(jobsThat("waiting")) as Job[];
    const now = [...running.map(({ id }) => id), "|", ...waiting.map(({ id }) => id)].join();
    if (now === told) return;
    told = now;

    const used = memoryOf(running);
    fill(memory, mac.memory, [
      [system, ink("deep")],
      [small.memory, ink("glass-3")],
      ...running.map((job): Part => [job.cost, hueOf(job.command)]),
      [large.memory - used, ink("free")],
    ]);
    runs.textContent = text.run(running.length);
    waits.textContent = text.wait(waiting.length);
    const next = waiting[0];
    why.textContent = !next
      ? ""
      : used + next.cost > large.memory
        ? text.noMemory(next.command)
        : text.noCore(mac.cores);
    place(line, cubes, running, waiting);
  }
  paint();
  return (elapsed) => {
    simulation.advance((elapsed / 1000) * SPEED);
    paint();
  };
}

/** Those that run on the left, those that wait on the right: a cube that gets its turn crosses. */
function place(
  line: HTMLElement,
  cubes: Map<number, SVGSVGElement>,
  running: Job[],
  waiting: Job[],
): void {
  const gone = new Set(cubes.keys());
  const put = (jobs: Job[], name: string) => {
    let left = 0;
    for (const { id, command, cost } of jobs) {
      gone.delete(id);
      const side = sideOf(cost) * ON_SCREEN;
      let cube = cubes.get(id);
      if (!cube) {
        cube = cubeAlone(command, side, true);
        cubes.set(id, cube);
        line.append(cube);
      }
      cube.setAttribute("class", name);
      cube.style.setProperty("--left", `${left.toFixed(0)}px`);
      left += side * 1.07 + 8;
    }
  };
  put(running, "runs");
  put(waiting, "waits-there");
  for (const id of gone) {
    const cube = cubes.get(id);
    cubes.delete(id);
    if (!cube) continue;
    cube.setAttribute("class", "done");
    setTimeout(() => cube.remove(), LEAVES_IN);
  }
}

/** GB, and their colour. */
type Part = [memory: number, colour: string];

/** One square for each GB, filled in order: a part ends inside a square when it must. */
function fill(box: HTMLElement, memory: number, parts: Part[]): void {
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
    const colours = `linear-gradient(90deg, ${stops.join(", ")})`;
    const old = box.children[square] as HTMLElement | undefined;
    if (old?.dataset.fill === colours) continue;
    // A new element, so that only the squares that change land again.
    const one = make("i");
    one.dataset.fill = colours;
    one.style.setProperty("--fill", colours);
    one.style.setProperty("--turn", String(square));
    if (old) old.replaceWith(one);
    else box.append(one);
  }
}

function fact(amount: string, what: string, colour: string): HTMLElement {
  const box = make("div.measure", make("dt.figure", amount), make("dd", what));
  box.style.setProperty("--mark", ink(colour));
  return box;
}
