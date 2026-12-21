import {
  animate,
  arrive,
  cameFromOutside,
  finished,
  inSequence,
  riseOf,
  startOf,
} from "../arrival.ts";
import { find, make } from "../dom.ts";
import { drawLiquid, flood, levelAlong, type Mark } from "../draw/liquid.ts";
import { page, type Rendering, wait } from "../lifetime.ts";
import { easeOf, timeOf } from "../motion.ts";
import { fillReel } from "../reel.ts";
import { drawScene } from "../scene/scene.ts";
import { AGENT_NAMES, type Words } from "../text/words.ts";
import { VISITOR } from "../visitor.ts";
import { showCommand } from "./command.ts";

/** The amounts the title climbs through as it comes in, each with the level of water it lands with (1 reaches the top
    of the digits): the first one fills as the reel stops on it, the later ones as they turn in; the last one stays. */
const FIRST = { memory: 8, level: 0.35 };
const LAST = { memory: 64, level: 1.08 };
const LATER = [{ memory: 16, level: 0.6 }, { memory: 32, level: 0.85 }, LAST];
const AMOUNTS = [FIRST, ...LATER];
/** Before the first amount, the water is all but gone. */
const EMPTY = 0.08;
/** Before it stops on the first amount, the reel spins this many times past the others, from the last one: the title
    shows where it will end before it moves. */
const SPIN_ROUNDS = 2;
const SPIN = Array.from({ length: SPIN_ROUNDS }, () => [LAST, ...LATER.slice(0, -1)]).flat();
/** What the reel holds: the spin, then the amounts. */
const ON_THE_REEL = [...SPIN, ...AMOUNTS];
/** Where an amount stands on the reel, past the spin (which shows the same amounts on the way). */
const placeOf = (amount: (typeof AMOUNTS)[number]): number => ON_THE_REEL.lastIndexOf(amount);
/** Spaces a line may break on; a no-break space is not one of them. */
const BREAKS = /([ \t\n]+)/;
/** The start of a text, up to the first space a line may break on. */
const GLUED = /^[^ \t\n]*/;

/** A word of the title, and each block after it, rises into place; the agents fall in and land with a bounce. The
    distances and angles are the theme's. */
const RISE: Keyframe[] = [
  { opacity: 0, translate: "0 var(--word-rise)" },
  { opacity: 1, translate: "0 0" },
];
/** Of the time of their fall, the part after which the agents have landed and settle back. */
const LANDED = 0.6;
const DROP: Keyframe[] = [
  { opacity: 0, translate: "0 var(--drop-from)", rotate: "var(--drop-tilt)" },
  { opacity: 1, translate: "0 var(--drop-past)", rotate: "var(--drop-tilt-back)", offset: LANDED },
  { opacity: 1, translate: "0 0", rotate: "0deg" },
];

/** One part of the hero as it comes in: what moves, its place in the one sequence of the hero, and how it moves. */
interface Riser {
  element: HTMLElement;
  order: number;
  keyframes: Keyframe[];
}

/** What the first screen is made of, for its arrival. */
interface Title {
  sequence: Riser[];
  /** The place of the amount in the sequence: its reel starts to turn as it comes in. */
  amountOrder: number;
  /** The window the amounts turn in, and what stands in it: an amount and what is tied to it, the amount holding water. */
  roll: HTMLElement;
  shown: (memory: number) => { box: HTMLElement; word: HTMLElement };
}

export function showHero(words: Words, rendering: Rendering): void {
  const { title, lead } = words.hero;
  const command = make("div.command");
  showCommand(command, words);
  readIn(words.gigabytes);
  const [before = "", agentsText = "", after = ""] = title(
    words.machines[VISITOR.machine].name,
  ).split("*");
  const [start = "", rest = ""] = before.split("#");
  // What follows the amount with no space to break on stays with it: "?" in English, " ?" in French.
  const [tied = ""] = rest.match(GLUED) ?? [];
  const end = rest.slice(tied.length);
  // The amount turns in its own window, with what is tied to it: nothing after it on the line moves.
  const shown = (memory: number) => {
    const word = make("span", words.gigabytes(memory));
    return { box: make("span", word, tied), word };
  };
  const roll = make("span.roll");
  const amount = make("span.amount", roll);
  const agents = make("span.agents-word", agentsText);
  const { nodes, placed, lines } = oneByOne(start, amount, end, agents, after);
  const marked = lead<HTMLElement>({
    weigh: (part) => make("b.weigh", part),
    run: (part) => make("b.run", part),
    wait: (part) => make("b.wait", part),
  });
  const blocks = [make("p", ...marked), command, supports(words)];
  find("promise").replaceChildren(make("h1", ...nodes), ...blocks);
  // One sequence for the whole hero: the words of the title, then each block, on a line of its own.
  const lined = [...placed, ...blocks.map((element, index) => ({ element, line: lines + index }))];
  const sequence = inSequence(lined).map(({ element, order }) => ({
    element,
    order,
    keyframes: element === agents ? DROP : RISE,
  }));
  const amountRises = sequence.find(({ element }) => element === amount);
  if (!amountRises) throw new Error("the title of the hero has no amount");
  const parts = { sequence, amountOrder: amountRises.order, roll, shown };
  arrive(
    {
      play: (signal) => play(parts, signal),
      end: () => {
        const { box, word } = shown(LAST.memory);
        const reel = fillReel(roll, [box]);
        const still = levelAlong([0, LAST.level]);
        flood(reel, [drawLiquid(word, rendering.life)], still, rendering.life);
      },
    },
    rendering,
    cameFromOutside(),
  );
}

/**
 * The first screen comes in (the owner's pick, variant F, 21 Dec): its parts rise in one sequence. As the amount
 * rises, its reel spins past the other amounts and stops on 8 GB as the water fills it; then 16, 32 and 64 GB turn in,
 * one beat apart. The water is one body seen through every amount: it rises only as the reel turns, and comes to rest
 * on the last, full. Swapping the choreography is swapping this function.
 */
async function play(title: Title, signal: AbortSignal): Promise<void> {
  const { sequence, amountOrder, roll, shown } = title;
  const rising = sequence.map(({ element, order, keyframes }) =>
    animate(element, keyframes, riseOf(order), signal),
  );
  const values = ON_THE_REEL.map(({ memory }) => shown(memory));
  const boxes = values.map(({ box }) => box);
  const reel = fillReel(roll, boxes);
  // A reader of the page hears the amount the reel stands on, never the ones it passes.
  const standsOn = (place: number) => {
    for (const [each, box] of boxes.entries())
      if (each === place) box.removeAttribute("aria-hidden");
      else box.setAttribute("aria-hidden", "true");
  };
  standsOn(0);
  // Empty where the reel starts, then each amount's own level the moment the reel stands on it.
  const landings = AMOUNTS.map((amount): Mark => [placeOf(amount), amount.level]);
  const water = flood(
    reel,
    values.map(({ word }) => drawLiquid(word, signal)),
    levelAlong([0, EMPTY], ...landings),
    signal,
  );
  const spins = {
    delay: startOf(amountOrder),
    duration: timeOf("--spin-time"),
    easing: easeOf("--spin-ease"),
  };
  await finished([reel.turn(placeOf(FIRST), spins, signal)]);
  standsOn(placeOf(FIRST));
  const turns = { duration: timeOf("--roll-time"), easing: easeOf("--rise-ease") };
  for (const amount of LATER) {
    await wait(timeOf("--roll-beat"), signal);
    await finished([reel.turn(placeOf(amount), turns, signal)]);
    standsOn(placeOf(amount));
  }
  await finished(rising);
  // The waves calm down by time: off the screen, where no frame is drawn, the arrival still ends.
  await wait(water.calmIn(), signal);
}

/** Each word of the title in its own box, with the line it stands on, so that they can come in one after the other. */
function oneByOne(...parts: (string | HTMLElement)[]): {
  nodes: Node[];
  placed: { element: HTMLElement; line: number }[];
  lines: number;
} {
  const placed: { element: HTMLElement; line: number }[] = [];
  let line = 0;
  const word = (element: HTMLElement) => {
    element.classList.add("word");
    placed.push({ element, line });
    return element;
  };
  const nodes = parts.flatMap((part) =>
    typeof part !== "string"
      ? [word(part)]
      : part
          .split(BREAKS)
          .filter(Boolean)
          .map((piece) => {
            if (!BREAKS.test(piece)) return word(make("span", piece));
            if (piece.includes("\n")) line++;
            return document.createTextNode(piece);
          }),
  );
  return { nodes, placed, lines: line + 1 };
}

/** What Menisk works with, then where it goes: the agents stand out, the language joins the names. */
function supports(words: Words): HTMLElement {
  const { on, once, systemNames, notYet } = words.hero;
  const list = new Intl.ListFormat(words.language, { type: "conjunction" });
  // A line breaks between names, never inside one, and never inside "on macOS and Linux".
  const whole = (text: string) => text.replaceAll(" ", "\u00a0");
  const agents = list
    .formatToParts(AGENT_NAMES.map(whole))
    .map((part) => (part.type === "element" ? make("b", part.value) : part.value));
  const where = `, ${whole(`${on} ${list.format(systemNames)}.`)}`;
  const today = VISITOR.machine === "windows" ? `${where} ${notYet}` : where;
  return make("p.small", ...agents, today, make("br"), once);
}

// The glass is drawn once for the visit; it comes in with the first screen, on the same condition.
const scene = drawScene(find("scene"), VISITOR.memory);
const readIn = scene.read;
arrive(scene.arrival, page, cameFromOutside());
