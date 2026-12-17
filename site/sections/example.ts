import { capacityOf } from "../../src/domain/machine.ts";
import { find, heading, make, onceSeen } from "../dom.ts";
import { hueOf } from "../draw/cube.ts";
import { type Job, jobOf, memoryOf, startTogether } from "../queue.ts";
import type { Words } from "../text/words.ts";
import { BIG, BIG_NAMES, drawBalance } from "./balance.ts";

/** Of the memory, measured with the hundred commands of the balance. */
const PART_OF_BIG = 0.51;

/** The Mac on which the big ones start, and the end of the ruler they are measured with. */
const MAC = { memory: 16, cores: 10 };
const RULER = 20;

export function showExample(words: Words): void {
  const { title, lead, big, small, part } = words.example;
  const side = (count: number, what: string, share: number) =>
    make("p", make("b", `${count} ${what}`), make("span.figure", words.percent(share)), ` ${part}`);
  const together = startedTogether(words);
  find("example").replaceChildren(
    make(
      "div.page",
      heading(title, lead),
      make(
        "div.balance",
        drawBalance(),
        make("div.sides", side(5, big, PART_OF_BIG), side(95, small, 1 - PART_OF_BIG)),
      ),
      together,
    ),
  );
  onceSeen(together);
}

/** The five big ones on a Mac of 16 GB: all at once, then in the turns that the queue gives them. */
function startedTogether(words: Words): HTMLElement {
  const { example: text, gigabytes } = words;
  const capacity = capacityOf(MAC);
  const system = MAC.memory - capacity.large.memory - capacity.small.memory;
  const weights = BIG.flatMap(({ cubes, memory }) => Array<number>(cubes).fill(memory));
  const jobs = weights.map((cost, id) => jobOf(BIG_NAMES[id] ?? "build", cost, id, capacity));
  const turns: Job[][] = [];
  for (let left = jobs; left.length > 0; ) {
    const { running, waiting } = startTogether(left, capacity);
    turns.push(running);
    left = waiting;
  }

  const bar = (running: Job[]) => {
    const parts = [
      part(system, "var(--soft)", words.example.system),
      ...running.map(({ command, cost }) => part(cost, hueOf(command), command)),
    ];
    return make("div.bar-of-memory", ...parts);
  };
  const limit = make("div.limit", make("span", text.limit(gigabytes(MAC.memory))));
  limit.style.left = `${(MAC.memory / RULER) * 100}%`;
  const tooMuch = gigabytes(system + memoryOf(jobs) - MAC.memory);
  return make(
    "div.together",
    make("h3", text.together),
    make(
      "div.ruler",
      limit,
      make("p", make("b", text.atOnce), text.tooMuch(tooMuch)),
      bar(jobs),
      make("p", make("b", text.inTurn), text.fits(turns.length)),
      ...turns.map(bar),
    ),
  );
}

function part(memory: number, colour: string, name: string): HTMLElement {
  const box = make("i", name);
  box.style.width = `${(memory / RULER) * 100}%`;
  box.style.background = colour;
  return box;
}
