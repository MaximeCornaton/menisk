import { drawLiquid, flood, levelAlong } from "../draw/liquid.ts";
import { arrive, finished, startOf } from "../kit/arrival.ts";
import { showCommand } from "../kit/command.ts";
import { find, make } from "../kit/dom.ts";
import { heroSequence, type Riser, riseHero, wordByWord } from "../kit/hero.ts";
import { page, type Rendering } from "../kit/lifetime.ts";
import { easeOf, timeOf } from "../kit/motion.ts";
import { inviteTo } from "../kit/onward.ts";
import { fillReel } from "../kit/reel.ts";
import { cameFromOutside } from "../language.ts";
import { INSTALL_LINE } from "../repository.ts";
import { drawScene } from "../scene/scene.ts";
import { AGENT_NAMES, type Words } from "../text/words.ts";
import { saidToVisitor, VISITOR } from "../visitor.ts";
import { climb, LAST, LEVELS, ON_THE_REEL } from "./climb.ts";

/** The start of a text, up to the first space a line may break on. */
const GLUED = /^[^ \t\n]*/;

/** Of the time of their fall, the part after which the agents have landed and settle back. */
const LANDED = 0.6;
/** The agents of the title fall in from above and land with a bounce, not as the other words rise. The distances and
    angles are the theme's. */
const DROP: Keyframe[] = [
  { opacity: 0, translate: "0 var(--drop-from)", rotate: "var(--drop-tilt)" },
  { opacity: 1, translate: "0 var(--drop-past)", rotate: "var(--drop-tilt-back)", offset: LANDED },
  { opacity: 1, translate: "0 0", rotate: "0deg" },
];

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
  showCommand(command, [INSTALL_LINE], words);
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
  const heading = wordByWord(start, amount, end, agents, after);
  const marked = lead<HTMLElement>({
    weigh: (part) => make("b.weigh", part),
    run: (part) => make("b.run", part),
    wait: (part) => make("b.wait", part),
  });
  const said = [make("p", ...marked), command, supports(words)];
  const onward = inviteTo("how", words.nav.how);
  find("promise").replaceChildren(make("h1", ...heading.nodes), ...said);
  const sequence = heroSequence(heading, [...said, onward], new Map([[agents, DROP]]));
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
        flood(roll, reel, [drawLiquid(word, rendering.life)], still, rendering.life);
      },
    },
    rendering,
    cameFromOutside(),
  );
}

/** The first screen comes in: its parts rise in one sequence, and as the amount rises its reel climbs (climb.ts). */
async function play(title: Title, signal: AbortSignal): Promise<void> {
  const { sequence, amountOrder, roll, shown } = title;
  const rising = riseHero(sequence, signal);
  const values = ON_THE_REEL.map(({ memory }) => shown(memory));
  const reel = fillReel(
    roll,
    values.map(({ box }) => box),
  );
  const drawings = values.map(({ word }) => drawLiquid(word, signal));
  const water = flood(roll, reel, drawings, LEVELS, signal);
  const pace = {
    spin: {
      delay: startOf(amountOrder),
      duration: timeOf("--spin-time"),
      easing: easeOf("--spin-ease"),
    },
    turn: { duration: timeOf("--roll-time"), easing: easeOf("--rise-ease") },
    beat: timeOf("--roll-beat"),
  };
  await climb(reel, water, () => finished(rising), pace, signal);
}

/** What Menisk works with, then where it goes: the agents stand out, the language joins the names. */
function supports(words: Words): HTMLElement {
  const { on, tried, once, systemNames, onWindows } = words.hero;
  const list = new Intl.ListFormat(words.language, { type: "conjunction" });
  // A line breaks between names, never inside one, and never inside what is said of the systems.
  const whole = (text: string) => text.replaceAll(" ", "\u00a0");
  const agents = list
    .formatToParts(AGENT_NAMES.map(whole))
    .map((part) => (part.type === "element" ? make("b", part.value) : part.value));
  const systems = whole(`${on} ${list.format(systemNames)}.`);
  const where = saidToVisitor(`, ${systems}`, whole(onWindows));
  return make("p.small", ...agents, where, make("br"), tried, make("br"), once);
}

// The glass is drawn once for the visit; it comes in with the first screen, on the same condition.
const scene = drawScene(find("scene"), VISITOR.memory);
const readIn = scene.read;
arrive(scene.arrival, page, cameFromOutside());
