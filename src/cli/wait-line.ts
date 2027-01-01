import type { Place } from "../domain/decide.ts";
import { forAgent } from "./terminal/agent-line.ts";
import { type Inline, v } from "./terminal/blocks.ts";
import { waitWords } from "./wait-reason-text.ts";

/** Where a job waits, which begins the line: the page of the site shows that much of it. */
export const placeWords = ({ place, of }: Pick<Place, "place" | "of">): Inline => [
  `waiting, place ${place} of ${of}`,
];

/**
 * What an agent reads each time its command waits, so one short line that never grows:
 * `waiting, place 1 of 3, needs about 4.0GB, the queue lacks 1.2GB for this job`.
 */
export const waitLine = ({ station, cost, ...at }: Place): string =>
  forAgent([...placeWords(at), ", needs about ", v.size(cost), ", ", ...waitWords(station)]);

/** Said once, as a job enters with a `--cost` that its runs showed too low: what teaches the agent that wrote it. */
export const overruledLine = (asked: number, booked: number): string =>
  forAgent([
    "the last runs of this command here used up to ",
    v.size(booked),
    ", so that is booked, not the ",
    v.size(asked),
    " of --cost",
  ]);
