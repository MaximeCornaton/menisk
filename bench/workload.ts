import { seeded, shuffled } from "./random.ts";

/** Million rounds of the job's loop that one core does in one second, on the runner the benchmark was set on. */
const ROUNDS_PER_CPU_SECOND = 400;
const MIB_PER_GIB = 1024;

interface Kind {
  /** A job that a person waits for: its wait and run are reported. */
  small: boolean;
  /** GiB for a small job, a share of the machine's memory for a large one. */
  size: number;
  cpuSeconds: number;
  threads: number;
}

const small = (gib: number, cpuSeconds: number): Kind => ({
  small: true,
  size: gib,
  cpuSeconds,
  threads: 1,
});
const large = (share: number, cpuSeconds: number): Kind => ({
  small: false,
  size: share,
  cpuSeconds,
  threads: 2,
});

const LIGHT_SMALL = small(0.1, 0.5);
const MIDDLE_SMALL = small(0.2, 1);
const HEAVY_SMALL = small(0.3, 2);

interface Scenario {
  /** How many jobs of each kind. */
  mix: readonly (readonly [Kind, number])[];
  /** Seconds over which the jobs arrive. */
  window: number;
}

export const SCENARIOS = {
  /** Several agents at work at once: large jobs together ask for more than the machine holds. */
  busy: {
    mix: [
      [LIGHT_SMALL, 12],
      [MIDDLE_SMALL, 10],
      [HEAVY_SMALL, 8],
      [large(0.2, 12), 3],
      [large(0.35, 20), 2],
      [large(0.55, 30), 1],
    ],
    window: 30,
  },
  /** Large jobs all asked for at once, several times what the machine holds. */
  crowded: {
    mix: [
      [LIGHT_SMALL, 6],
      [MIDDLE_SMALL, 6],
      [HEAVY_SMALL, 6],
      [large(0.25, 12), 4],
      [large(0.4, 20), 3],
      [large(0.55, 30), 1],
    ],
    window: 10,
  },
  /** The same jobs with large ones half as large: memory is short far less often. */
  modest: {
    mix: [
      [LIGHT_SMALL, 12],
      [MIDDLE_SMALL, 10],
      [HEAVY_SMALL, 8],
      [large(0.1, 12), 3],
      [large(0.175, 20), 2],
      [large(0.275, 30), 1],
    ],
    window: 30,
  },
  /** One or two agents: jobs rarely meet. */
  calm: {
    mix: [
      [LIGHT_SMALL, 7],
      [MIDDLE_SMALL, 6],
      [HEAVY_SMALL, 5],
      [large(0.2, 12), 2],
      [large(0.35, 20), 1],
    ],
    window: 60,
  },
  /** Many short jobs of little memory: only the processor is short. */
  cpu: {
    mix: [
      [small(0.1, 1), 16],
      [small(0.1, 2), 16],
      [small(0.1, 4), 16],
    ],
    window: 5,
  },
} satisfies Record<string, Scenario>;

export interface Job {
  /** Seconds after the start of the run at which it is asked for. */
  at: number;
  small: boolean;
  /** GiB it holds at its peak, what a perfect announcement would say; none when nobody knows. */
  peak: number | undefined;
  command: readonly string[];
  folder: string;
}

/** The jobs of one scenario, in the order they arrive: the seed fixes which comes when. */
export function syntheticJobs(
  { mix, window }: Scenario,
  seed: number,
  machine: { memoryGib: number; program: string; folder: string },
): Job[] {
  const random = seeded(seed);
  const kinds = shuffled(
    mix.flatMap(([kind, count]) => Array<Kind>(count).fill(kind)),
    random,
  );
  const times = kinds.map(() => random() * window).sort((a, b) => a - b);
  return kinds.map((kind, n) => {
    const gib = kind.small ? kind.size : kind.size * machine.memoryGib;
    return {
      at: times[n] ?? 0,
      small: kind.small,
      peak: gib,
      command: [
        machine.program,
        String(Math.round(gib * MIB_PER_GIB)),
        String(kind.cpuSeconds * ROUNDS_PER_CPU_SECOND),
        String(kind.threads),
      ],
      folder: machine.folder,
    };
  });
}

/** Seconds over which the real checks of all the copies are asked for. */
const REAL_WINDOW = 10;
/** What an agent runs in one copy of this repository before it hands back. */
const REAL_CHECKS = [
  { small: false, command: ["bunx", "tsc", "--noEmit"] },
  { small: false, command: ["bunx", "tsc", "--noEmit", "-p", "site"] },
  { small: true, command: ["bun", "test", "--timeout=90000", "./tests/domain"] },
];

/** The checks of this repository in several copies of it, each a worktree. */
export function realJobs(copies: readonly string[], seed: number): Job[] {
  const random = seeded(seed);
  const asked = shuffled(
    copies.flatMap((folder) => REAL_CHECKS.map((check) => ({ ...check, folder }))),
    random,
  );
  const times = asked.map(() => random() * REAL_WINDOW).sort((a, b) => a - b);
  return asked.map((job, n) => ({ ...job, at: times[n] ?? 0, peak: undefined }));
}
