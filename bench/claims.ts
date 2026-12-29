// The claims of this benchmark and their lines, written before any result. They are never changed afterwards.
import { BALANCED, FULL, NOTHING, TWO_AT_ONCE } from "./names.ts";
import type { Outcome } from "./result.ts";

/** A claim holds when its line is met in this share of the pairs, of at least this many. */
const SHARE_OF_PAIRS = 0.9;
const LEAST_PAIRS = 10;
/** A claim that something never happens is met in every pair or not at all. */
const EVERY_PAIR = 1;
/** Short of memory: this share of the time under warning, or this much swapped out, or a command ended. */
const SHORT_WARNING_SHARE = 0.1;
const SHORT_SWAP_GIB = 1;
/** What `full` may cost more than `balanced` and still cost nothing. */
const WARNING_MARGIN = 0.05;
const SWAP_MARGIN_GIB = 1;

interface Claim {
  name: string;
  /** The contender the claim is about, and the one it is read against. */
  of: string;
  against: string;
  /** The claim that must hold for this one to be made. */
  needs?: Claim;
  /** The share of the pairs, `SHARE_OF_PAIRS` when not said. */
  share?: number;
  met: (mine: Outcome, other: Outcome) => boolean;
}

/** All of the work done, and before the other, which may have given some of it up. */
const doneSooner = (mine: Outcome, other: Outcome): boolean =>
  mine.unfinished === 0 && (other.unfinished > 0 || mine.total < other.total);
const smallSooner = (mine: Outcome, other: Outcome): boolean =>
  mine.smallMedian < other.smallMedian;

const SHORT_OF_MEMORY: Claim = {
  name: "A. the Mac is short of memory with no queue",
  of: NOTHING,
  against: NOTHING,
  met: (nothing) =>
    nothing.warningShare >= SHORT_WARNING_SHARE ||
    nothing.swappedOutGib >= SHORT_SWAP_GIB ||
    nothing.killed > 0,
};

const CLAIMS: readonly Claim[] = [
  SHORT_OF_MEMORY,
  {
    name: "B. balanced loses nothing",
    of: BALANCED,
    against: NOTHING,
    needs: SHORT_OF_MEMORY,
    share: EVERY_PAIR,
    met: (mine) => mine.killed === 0 && mine.unfinished === 0,
  },
  {
    name: "C. balanced is under warning less than with no queue",
    of: BALANCED,
    against: NOTHING,
    needs: SHORT_OF_MEMORY,
    met: (mine, other) => mine.warningShare < other.warningShare,
  },
  {
    name: "D. balanced swaps out less than with no queue",
    of: BALANCED,
    against: NOTHING,
    needs: SHORT_OF_MEMORY,
    met: (mine, other) => mine.swappedOutGib < other.swappedOutGib,
  },
  {
    name: "E. balanced done sooner than no queue",
    of: BALANCED,
    against: NOTHING,
    met: doneSooner,
  },
  {
    name: "F. balanced done sooner than 2 at once",
    of: BALANCED,
    against: TWO_AT_ONCE,
    met: doneSooner,
  },
  {
    name: "G. small commands sooner than with no queue",
    of: BALANCED,
    against: NOTHING,
    met: smallSooner,
  },
  {
    name: "H. small commands sooner than with 2 at once",
    of: BALANCED,
    against: TWO_AT_ONCE,
    met: smallSooner,
  },
  { name: "I. full done sooner than balanced", of: FULL, against: BALANCED, met: doneSooner },
  {
    name: "J. full costs no warning",
    of: FULL,
    against: BALANCED,
    met: (mine, other) => mine.warningShare <= other.warningShare + WARNING_MARGIN,
  },
  {
    name: "K. full costs no swap",
    of: FULL,
    against: BALANCED,
    met: (mine, other) => mine.swappedOutGib <= other.swappedOutGib + SWAP_MARGIN_GIB,
  },
];

/** The pairs of one case that met the line of a claim, of those that ran both, and what that says. */
function judge(claim: Claim, outcomes: readonly Outcome[]) {
  const of = (round: number, contender: string) =>
    outcomes.find((o) => o.round === round && o.contender === contender);
  const met = [...new Set(outcomes.map(({ round }) => round))].flatMap((round) => {
    const mine = of(round, claim.of);
    const other = of(round, claim.against);
    return mine && other ? [claim.met(mine, other)] : [];
  });
  const count = met.filter(Boolean).length;
  const verdict =
    met.length < LEAST_PAIRS
      ? "not judged, fewer than 10 pairs"
      : count >= (claim.share ?? SHARE_OF_PAIRS) * met.length
        ? "holds"
        : "does not hold";
  return { count, pairs: met.length, verdict };
}

/** The verdict of every claim whose contenders ran, on the outcomes of one case. */
export function verdicts(outcomes: readonly Outcome[]): string[] {
  const ran = new Set(outcomes.map(({ contender }) => contender));
  return CLAIMS.filter((claim) => ran.has(claim.of) && ran.has(claim.against)).map((claim) => {
    const { count, pairs, verdict } = judge(claim, outcomes);
    const needed = claim.needs && judge(claim.needs, outcomes).verdict !== "holds";
    const said = needed ? `not claimed: ${claim.needs?.name} does not hold` : verdict;
    return `| ${claim.name} | ${count} of ${pairs} | ${said} |`;
  });
}
