import type { Station } from "../app/wait-for-turn.ts";
import type { Pressure, WaitReason } from "../domain/queue.ts";
import { pressureReason } from "../domain/queue.ts";
import { type Inline, v } from "./terminal/blocks.ts";

/** What a job behind says before the refusal of the head it waits for, given the place of that head in the lane. */
const behindWords = (place: number) => `behind place ${place}, which does not fit: `;

/** The clause of a lane that lacks memory, for the job it is said of: `who` is "this job" to a head, "that job" to a job behind. */
const lacksFor = (gb: number, who: string): Inline => [
  "this lane lacks ",
  v.size(gb),
  ` for ${who}`,
];

/** Which job is the big one of a head that waits for a job larger than its lane. */
type Big = Extract<WaitReason, { why: "alone" }>["big"];

/** What the head itself is told of that wait: one text for each case of `big`. */
const ALONE_OF_HEAD: Record<Big, string> = {
  itself: "this job needs more than its lane holds: it waits for the lane to be empty",
  another: "a job in this lane needs more than it holds: this one waits for it to end",
};

/** What a job behind is told of it: one text for each case of `big`. */
const ALONE_OF_BEHIND: Record<Big, string> = {
  itself: "that job needs more than the lane holds and waits for it to be empty",
  another: "that job waits for a job larger than the lane to end",
};

/**
 * The words of a refusal for the job it stops, as the head of its lane: the banner of the machine, the line of a
 * job on the screen and the line an agent reads while its command waits all take them from here, so they never
 * differ. The banner of a machine short of memory and of one out of it are the words `menisk status` always had.
 */
function clauseOf(reason: WaitReason): Inline {
  switch (reason.why) {
    case "out of memory":
      return ["the machine is out of memory: a job starts only when none runs"];
    case "short of memory":
      return ["the machine is short of memory: large jobs run one at a time"];
    case "alone":
      return [ALONE_OF_HEAD[reason.big]];
    case "at once":
      return [`${reason.jobs} jobs already run at once in this lane`];
    case "memory":
      return lacksFor(reason.gb, "this job");
  }
}

/**
 * The refusal of a head told of the head and not of the job behind it. Every reason is decided here, with no
 * default: a reason whose words speak of "this job" is a type error until its words for a job behind are chosen.
 */
function headOfBehind(reason: WaitReason): Inline {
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
 * What a waiting job stands on: its own refusal when it is the head of its lane, and when it is behind the head,
 * the place of that head and its refusal, told of that job and not of this one.
 */
export function stationWords(station: Station): Inline {
  if (station.kind === "head") return clauseOf(station.reason);
  return [behindWords(station.place), ...headOfBehind(station.ahead)];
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

/** What a machine under pressure tells before anything else, none when it is normal. */
export function bannerOf(pressure: Pressure): Inline | undefined {
  const reason = pressureReason(pressure);
  return reason ? sentenceOf(reason) : undefined;
}
