// The claims of this benchmark and their lines, written before any result. They are never changed afterwards.
import { MENISK, NOTHING, SLOTS, slotsName } from "./names.ts";
import type { Outcome } from "./result.ts";

/** A claim holds when its line is met in this share of the pairs, of at least this many. */
const SHARE_OF_PAIRS = 0.9;
const LEAST_PAIRS = 10;
/** Swapping this much without a queue is being short of memory, as a kill is. */
const SHORT_SWAP_GIB = 1;
/** What Menisk may cost when memory is enough: on the time until all is done, and on a small command. */
const MOST_TOTAL_RATIO = 1.15;
const MOST_SMALL_EXTRA_SECONDS = 5;

interface Claim {
  name: string;
  case: "short" | "enough";
  /** The contender Menisk, or for the first claim the case itself, is read against. */
  against: string;
  /** The claim that must hold for this one to be made. */
  needs?: Claim;
  /** Undefined when this system does not count what the line reads: the pair is not judged. */
  met: (menisk: Outcome, other: Outcome) => boolean | undefined;
}

const SHORT_OF_MEMORY: Claim = {
  name: "A. memory runs short without a queue",
  case: "short",
  against: NOTHING,
  met: (_, nothing) => (nothing.oomKills ?? 0) > 0 || nothing.swappedGib >= SHORT_SWAP_GIB,
};

const CLAIMS: readonly Claim[] = [
  SHORT_OF_MEMORY,
  {
    name: "B. nothing killed, nothing unfinished",
    case: "short",
    against: NOTHING,
    needs: SHORT_OF_MEMORY,
    met: (menisk) =>
      menisk.oomKills === null ? undefined : menisk.oomKills === 0 && menisk.unfinished === 0,
  },
  ...SLOTS.map(
    (count): Claim => ({
      name: `C. small commands sooner than with ${slotsName(count)}`,
      case: "short",
      against: slotsName(count),
      met: (menisk, slots) => menisk.smallMedian < slots.smallMedian,
    }),
  ),
  {
    name: "D. all done within 1.15 times of no queue",
    case: "enough",
    against: NOTHING,
    met: (menisk, nothing) => menisk.total <= MOST_TOTAL_RATIO * nothing.total,
  },
  {
    name: "E. small commands within 5 s of no queue",
    case: "enough",
    against: NOTHING,
    met: (menisk, nothing) => menisk.smallMedian <= nothing.smallMedian + MOST_SMALL_EXTRA_SECONDS,
  },
];

/** The pairs that met the line of a claim, of those that could be judged, and what that says. */
function judge(claim: Claim, outcomes: readonly Outcome[]) {
  const of = (round: number, contender: string) =>
    outcomes.find((o) => o.case === claim.case && o.round === round && o.contender === contender);
  const rounds = [...new Set(outcomes.map(({ round }) => round))];
  const met = rounds.flatMap((round) => {
    const menisk = of(round, MENISK);
    const other = of(round, claim.against);
    const judged = menisk && other ? claim.met(menisk, other) : undefined;
    return judged === undefined ? [] : [judged];
  });
  const count = met.filter(Boolean).length;
  const verdict =
    met.length < LEAST_PAIRS
      ? "not judged, fewer than 10 pairs"
      : count >= SHARE_OF_PAIRS * met.length
        ? "holds"
        : "does not hold";
  return { count, pairs: met.length, verdict };
}

/** The verdict of every claim, on the outcomes of one operating system. */
export function verdicts(outcomes: readonly Outcome[]): string[] {
  return CLAIMS.map((claim) => {
    const { count, pairs, verdict } = judge(claim, outcomes);
    const needed = claim.needs && judge(claim.needs, outcomes).verdict !== "holds";
    const said = needed ? `not claimed: ${claim.needs?.name} does not hold` : verdict;
    return `| ${claim.name} | ${claim.case} | ${count} of ${pairs} | ${said} |`;
  });
}
