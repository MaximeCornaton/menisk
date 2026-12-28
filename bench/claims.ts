// The claims of this benchmark and their lines, written before any result. They are never changed afterwards.
import { FIRST_RUN, FIRST_RUN_NEXT, NOTHING } from "./names.ts";
import type { Outcome } from "./result.ts";
import { median } from "./stats.ts";

/** A claim holds when its line is met in this share of the pairs, of at least this many. */
const SHARE_OF_PAIRS = 0.9;
const LEAST_PAIRS = 10;
const MOST_EXTRA_SECONDS = 5;
const MOST_EXTRA_GIB = 1.5;

interface Claim {
  name: string;
  against: string;
  met: (next: Outcome, other: Outcome) => boolean;
}

/** Oxlint is what these two projects lint one file with. */
const oxlintMedian = ({ commands }: Outcome): number =>
  median(
    commands
      .filter(({ project, command }) => project !== "excalidraw" && command === "lint one file")
      .map(({ asked, ended }) => ended - asked),
  );

const CLAIMS: readonly Claim[] = [
  {
    name: "F. oxlint within 5 s of no queue on a first run",
    against: NOTHING,
    met: (next, nothing) => oxlintMedian(next) <= oxlintMedian(nothing) + MOST_EXTRA_SECONDS,
  },
  {
    name: "G. small commands sooner than with 0.13.0 on a first run",
    against: FIRST_RUN,
    met: (next, before) => next.smallMedian < before.smallMedian,
  },
  {
    name: "H. no kill, nothing lost, a peak within 1.5 GiB of 0.13.0",
    against: FIRST_RUN,
    met: (next, before) =>
      next.oomKills === 0 && next.lost === 0 && next.peakGib <= before.peakGib + MOST_EXTRA_GIB,
  },
];

/** The verdict of every claim, on the outcomes of one operating system. */
export function verdicts(outcomes: readonly Outcome[]): string[] {
  const of = (round: number, contender: string) =>
    outcomes.find((o) => o.round === round && o.contender === contender);
  const rounds = [...new Set(outcomes.map(({ round }) => round))];
  return CLAIMS.map((claim) => {
    const met = rounds.flatMap((round) => {
      const next = of(round, FIRST_RUN_NEXT);
      const other = of(round, claim.against);
      return next && other ? [claim.met(next, other)] : [];
    });
    const count = met.filter(Boolean).length;
    const holds = count >= SHARE_OF_PAIRS * met.length ? "holds" : "does not hold";
    const verdict = met.length < LEAST_PAIRS ? "not judged, fewer than 10 pairs" : holds;
    return `| ${claim.name} | short | ${count} of ${met.length} | ${verdict} |`;
  });
}
