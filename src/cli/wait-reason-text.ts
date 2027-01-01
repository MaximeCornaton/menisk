import type { Station } from "../domain/decide.ts";
import type { Holder } from "../domain/holder.ts";
import type { Big, Machine, Refused, WaitReason } from "../domain/queue.ts";
import { HEAD_PATIENCE, pressureReason } from "../domain/queue.ts";
import { type Block, b, type Inline, type Step, v } from "./terminal/blocks.ts";

/** What a job behind says before the refusal of the job it waits behind, given the place of that job. */
const behindWords = (place: number) => `behind place ${place}, which cannot start yet: `;

/** The clause of a queue that lacks memory, for the job it is said of: "this job" when refused, "that job" to a job behind. */
const lacksFor = (gb: number, who: string): Inline => [
  "the queue lacks ",
  v.size(gb),
  ` for ${who}`,
];

/** What the refused job itself is told of that wait: one text for each case of `big`. */
const ALONE_OF_ITSELF: Record<Big, string> = {
  itself: "this job needs more than the queue may book: it waits for the queue to be empty",
  another: "a job needs more than the queue may book: this one waits for it to end",
};

/** What a job behind is told of it: one text for each case of `big`. */
const ALONE_OF_BEHIND: Record<Big, string> = {
  itself: "that job needs more than the queue may book and waits for it to be empty",
  another: "that job waits for a job larger than the queue may book to end",
};

/**
 * The words of a refusal for the job it stops: the banner of the machine, the line of a job on the screen and the
 * line an agent reads while its command waits all take them from here, so they never differ.
 */
function clauseOf(reason: WaitReason): Inline {
  switch (reason.why) {
    case "out of memory":
      return ["the machine is out of memory: a job starts only when none runs"];
    case "short of memory":
      return ["memory is short: at most ", v.size(reason.room), " may be booked"];
    case "alone":
      return [ALONE_OF_ITSELF[reason.big]];
    case "at once":
      return [`${reason.jobs} jobs already run at once`];
    case "memory":
      return lacksFor(reason.gb, "this job");
  }
}

/**
 * The refusal of a job told to the job behind it. Every reason is decided here, with no
 * default: a reason whose words speak of "this job" is a type error until its words for a job behind are chosen.
 */
function toldBehind(reason: WaitReason): Inline {
  switch (reason.why) {
    case "out of memory":
    case "short of memory":
    case "at once":
      return clauseOf(reason);
    case "alone":
      return [ALONE_OF_BEHIND[reason.big]];
    case "memory":
      return lacksFor(reason.gb, "that job");
  }
}

/**
 * What a waiting job stands on: its own refusal when it is refused, and when it would take the room of one ahead of
 * it, the place of that job and its refusal, told of that job and not of this one.
 */
export function stationWords(station: Station): Inline {
  if (station.kind === "refused") return clauseOf(station.reason);
  return [behindWords(station.place), ...toldBehind(station.ahead)];
}

/** What is true of a refused job until it has been passed for as long as it may be. */
const MAY_BE_PASSED = "any job that fits may pass it";
/** What is true of a refused job once it has been passed for as long as it may be. */
const ROOM_KEPT = "only jobs that leave it its room pass it";

/**
 * That jobs behind may start before a refused one, said once to the agent that waits: true for its whole wait,
 * whenever it reads it. Nothing for a job behind or one that is not the first refused.
 */
function passingRule(station: Station): Inline {
  if (station.kind !== "refused" || station.passable === undefined) return [];
  return station.passable === 0
    ? [`, ${ROOM_KEPT}`]
    : [`, ${MAY_BE_PASSED}; after `, v.duration(HEAD_PATIENCE), ` at most, ${ROOM_KEPT}`];
}

/** What the wait line says of where a job stands: its station, and whether it may be passed. */
export function waitWords(station: Station): Inline {
  return [...stationWords(station), ...passingRule(station)];
}

/** Who may still pass a refused job, on a line of its own under it, for a screen that shows the present. */
export function passingStep({ passable }: Refused): Step[] {
  if (passable === undefined) return [];
  const [name, facts]: [string, Inline] =
    passable === 0 ? [ROOM_KEPT, []] : [MAY_BE_PASSED, ["for ", v.duration(passable)]];
  return [{ mark: "more", name: v.text(name), facts }];
}

/** The clause of a pressure as a sentence of its own. */
function sentenceOf(reason: WaitReason): Inline {
  const [first, ...rest] = clauseOf(reason);
  return [
    typeof first === "string" ? first.charAt(0).toUpperCase() + first.slice(1) : "",
    ...rest,
    ".",
  ];
}

/** The one sentence on who holds the memory, for a person and an agent alike: it gives no order to stop anything. */
function holderWords({ name, pid, processes, used, system }: Holder): Inline {
  const where =
    processes === 1 ? `1 process (pid ${pid})` : `${processes} processes (largest: pid ${pid})`;
  const who = name === null ? "a program with no name to show" : `"${name}"`;
  const [what, remedy] = system
    ? [
        ", a process of macOS,",
        ", and only an administrator can: a restart of the Mac starts it afresh.",
      ]
    : ["", ": only whoever started it should."];
  return [
    `Outside the queue, ${who}${what} holds `,
    v.size(used),
    ` in ${where}, more than all the queue's jobs together. Menisk does not stop it${remedy}`,
  ];
}

/**
 * What a machine under pressure tells before anything else, nothing when it is normal: the shortage, then who holds
 * the memory when someone does.
 */
export function shortageBlocks(machine: Machine, holder?: Holder): Block[] {
  const reason = pressureReason(machine);
  if (!reason) return [];
  return [b.warning(sentenceOf(reason)), ...(holder ? [b.warning(holderWords(holder))] : [])];
}
