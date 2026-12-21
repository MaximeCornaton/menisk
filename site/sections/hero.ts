import { arrivesNow } from "../arrival.ts";
import { find, make } from "../dom.ts";
import { easeOf, timeOf } from "../motion.ts";
import { playScene } from "../scene/scene.ts";
import { AGENT_NAMES, type Words } from "../text/words.ts";
import { VISITOR } from "../visitor.ts";
import { showCommand } from "./command.ts";

/** The amounts the title climbs through as it comes in: the first fills, the others roll in, the last stays. */
const AMOUNTS = [8, 16, 32, 64] as const;
const [FIRST, , , LAST] = AMOUNTS;
/** Beats of the theme's stagger between the last word of the title and the next block, and between blocks. */
const PAUSE = 2;
/** Spaces a line may break on; a no-break space is not one of them. */
const BREAKS = /([ \t\n]+)/;
/** The start of a text, up to the first space a line may break on. */
const GLUED = /^[^ \t\n]*/;

export function showHero(words: Words): void {
  const { title, lead } = words.hero;
  const command = make("div.command");
  showCommand(command, words);
  readIn(words.gigabytes);
  const [before = "", agents = "", after = ""] = title(words.machines[VISITOR.machine].name).split(
    "*",
  );
  const [start = "", rest = ""] = before.split("#");
  // What follows the amount with no space to break on stays with it: "?" in English, " ?" in French.
  const [tied = ""] = rest.match(GLUED) ?? [];
  const end = rest.slice(tied.length);
  // The amount moves in its own window, with what is tied to it: nothing after it on the line moves.
  const turn = (water: HTMLElement) => make("span", water, tied);
  // Only the first amount fills as the title comes in; the next ones fill as they roll in.
  // Who does not see the title come in sees where it ends.
  const promise = find("promise");
  const arriving = fromOutside && arrivesNow(promise.id);
  const water = make("span.water.fills", words.gigabytes(arriving ? FIRST : LAST));
  const roll = make("span.roll", turn(water));
  const shown = (memory: number) => turn(make("span.water", words.gigabytes(memory)));
  const amount = make("span.amount", roll);
  const heading = make(
    "h1",
    ...oneByOne(start, amount, end, make("span.agents-word", agents), after),
  );
  const marked = lead<HTMLElement>({
    weigh: (part) => make("b.weigh", part),
    run: (part) => make("b.run", part),
    wait: (part) => make("b.wait", part),
  });
  promise.replaceChildren(heading, make("p", ...marked), command, supports(words));
  // Drawn again (another language), the first screen stays as it is.
  promise.classList.toggle("arriving", arriving);
  if (!arriving) return;
  // What follows the title comes in after its last word, one block after the other.
  const lastWord = heading.querySelectorAll(".rise").length - 1;
  for (const [index, block] of promise.querySelectorAll<HTMLElement>(":scope > :not(h1)").entries())
    block.style.setProperty("--i", String(lastWord + PAUSE * (index + 1)));
  countUp(water, FIRST, words.gigabytes).then((filled) => {
    if (filled) climb(roll, shown);
  });
}

/** Once the first amount has filled, the others roll in one after the other, each from below; the last one stays. */
async function climb(roll: HTMLElement, shown: (memory: number) => HTMLElement): Promise<void> {
  const timing = { duration: timeOf("--rise-time"), easing: easeOf("--rise-ease") };
  for (const memory of AMOUNTS.slice(1)) {
    const leaving = roll.lastElementChild;
    const coming = shown(memory);
    roll.append(coming);
    coming.animate([{ translate: "0 100%" }, { translate: "0 0" }], timing);
    coming.firstElementChild?.animate([{ "--fill": 0 }, { "--fill": 1 }], timing);
    await leaving?.animate([{ translate: "0 0" }, { translate: "0 -100%", opacity: 0 }], {
      ...timing,
      fill: "forwards",
    }).finished;
    leaving?.remove();
  }
}

/** Each word of the title in its own box, so that they can come in one after the other. */
function oneByOne(...parts: (string | HTMLElement)[]): Node[] {
  let index = 0;
  const rise = (element: HTMLElement) => {
    element.classList.add("rise");
    element.style.setProperty("--i", String(index++));
    return element;
  };
  return parts.flatMap((part) =>
    typeof part !== "string"
      ? [rise(part)]
      : part
          .split(BREAKS)
          .filter(Boolean)
          .map((piece) =>
            BREAKS.test(piece) ? document.createTextNode(piece) : rise(make("span", piece)),
          ),
  );
}

/** The amount counts up with the water that fills it: the number reads the level, so the two cannot part. Settles
    true when the water filled, false when the fill was cancelled (the title drawn again, or the reader asking for
    less movement): the counting stops either way. */
function countUp(water: Element, memory: number, gigabytes: Words["gigabytes"]): Promise<boolean> {
  const filling = water
    .getAnimations()
    .find((animation) => animation instanceof CSSAnimation && animation.animationName === FILLS);
  if (!filling) return Promise.resolve(false);
  const filled = filling.finished.then(
    () => true,
    () => false,
  );
  let counting = true;
  const step = () => {
    if (!counting) return;
    const level = Number.parseFloat(getComputedStyle(water).getPropertyValue("--fill")) || 0;
    water.textContent = gigabytes(Math.max(1, Math.round(memory * level)), 0);
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
  return filled.then((done) => {
    counting = false;
    water.textContent = gigabytes(memory);
    return done;
  });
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

/** The keyframes that fill the first amount as the title comes in (page.css). */
const FILLS = "fill-up";
/** Who comes from outside the site sees the first screen come in, once; who comes from another page of it finds the
    first screen as it lives. */
const fromOutside: boolean = !document.referrer.startsWith(location.origin);
const scene = find("scene");
const readIn = playScene(scene, VISITOR.memory, fromOutside && arrivesNow(scene.id));
