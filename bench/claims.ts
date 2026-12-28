// The claims of this benchmark and their lines, written before any result. They are never changed afterwards.
import { MENISK, NOTHING, SLOTS, slotsName } from "./names.ts";
import type { Outcome } from "./result.ts";

/** A claim holds when its line is met in this share of the pairs, of at least this many. */
const SHARE_OF_PAIRS = 0.9;
const LEAST_PAIRS = 10;
/** Swapping this much without a queue is being short of memory, as a kill is. */
const SHORT_SWAP_GIB = 1;
const TIGHT = "tight";

interface Claim {
  name: string;
  case: typeof TIGHT;
  /** The contender Menisk, or for the first claim the case itself, is read against. */
  against: string;
  /** The claim that must hold for this one to be made. */
  needs?: Claim;
  /** Undefined when this system does not count what the line reads: the pair is not judged. */
  met: (menisk: Outcome, other: Outcome) => boolean | undefined;
}

/** All of the work done, and before the other, which may have given some of it up. */
const doneSooner = (menisk: Outcome, other: Outcome): boolean =>
  menisk.unfinished === 0 && (other.unfinished > 0 || menisk.total < other.total);

const SHORT_OF_MEMORY: Claim = {
  name: "I. memory runs short without a queue",
  case: TIGHT,
  against: NOTHING,
  met: (_, nothing) => (nothing.oomKills ?? 0) > 0 || nothing.swappedGib >= SHORT_SWAP_GIB,
};

const CLAIMS: readonly Claim[] = [
  SHORT_OF_MEMORY,
  {
    name: "J. nothing killed, nothing lost, nothing unfinished",
    case: TIGHT,
    against: NOTHING,
    needs: SHORT_OF_MEMORY,
    met: (menisk) =>
      menisk.oomKills === null
        ? undefined
        : menisk.oomKills === 0 && menisk.lost === 0 && menisk.unfinished === 0,
  },
  {
    name: "K. all done sooner than with no queue",
    case: TIGHT,
    against: NOTHING,
    needs: SHORT_OF_MEMORY,
    met: doneSooner,
  },
  ...[NOTHING, ...SLOTS.map(slotsName)].map(
    (other): Claim => ({
      name: `L. small commands sooner than with ${other}`,
      case: TIGHT,
      against: other,
      needs: SHORT_OF_MEMORY,
      met: (menisk, rival) => menisk.smallMedian < rival.smallMedian,
    }),
  ),
  ...SLOTS.map(slotsName).map(
    (other): Claim => ({
      name: `M. all done sooner than with ${other}`,
      case: TIGHT,
      against: other,
      needs: SHORT_OF_MEMORY,
      met: doneSooner,
    }),
  ),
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
