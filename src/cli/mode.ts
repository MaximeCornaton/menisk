import { clock } from "../adapters/clock.ts";
import { readFacts } from "../adapters/machine.ts";
import { openReading, QueueStore } from "../adapters/queue-store.ts";
import { chooseMode, type ModeStatus, modeStatus } from "../app/mode.ts";
import type { QueueStatus } from "../app/queue-status.ts";
import { MODES, type Mode, modeNamed } from "../domain/mode.ts";
import type { HelpEntry } from "./help-entry.ts";
import { meniskFile } from "./menisk-file.ts";
import { processActs, processConnections } from "./process-acts.ts";
import { type Block, b, type Inline, type Report, v } from "./terminal/blocks.ts";
import { UsageError } from "./usage-error.ts";

export const MODE_HELP: HelpEntry = {
  name: "mode",
  about:
    "How much memory the large jobs may book together. full starts more at once; only a person at a terminal sets it.",
  options: MODES.join("  "),
};

/** The one sentence of a mode, for `menisk mode` and the head of `menisk status`. */
function modeLine({ large, mode }: ModeStatus): Inline {
  const name = mode ? ["full (chosen ", v.duration(mode.age), " ago)"] : ["balanced"];
  return [...name, ": large jobs may book ", v.size(large)];
}

/** What `menisk mode` answers. */
export const modeDoc = (status: ModeStatus): Block[] => [b.summary(modeLine(status))];

/** What the head of a status says of the mode: nothing in balanced. */
export const modeHead = ({ capacity, mode }: Pick<QueueStatus, "capacity" | "mode">): Block[] =>
  mode ? [b.note(modeLine({ large: capacity.large.memory, mode }))] : [];

/** The mode named on the command line, undefined when none is: the mode is then only told. */
function asked([word, ...more]: string[]): Mode | undefined {
  if (word === undefined) return undefined;
  const mode = modeNamed(word);
  if (mode === undefined || more.length > 0)
    throw new UsageError(`mode takes ${MODES.join(" or ")}, or nothing`);
  return mode;
}

/** `person`: a person at a terminal, who alone sets a mode, so that no agent does. */
export async function mode(args: string[], person: boolean): Promise<Report> {
  const wanted = asked(args);
  if (wanted && !person) throw new UsageError("the mode is set by a person at a terminal");
  const status = wanted ? await choose(wanted) : await told();
  return { doc: modeDoc(status) };
}

async function choose(wanted: Mode): Promise<ModeStatus> {
  const acts = await processActs("mode");
  const store = new QueueStore(meniskFile("queue.db"), processConnections);
  try {
    const chosen = acts.run("mode", (act) =>
      chooseMode(store, act, readFacts(), wanted, clock.now().wall),
    );
    if (chosen === "not offered")
      throw new UsageError(
        `${wanted} is only for a system that lends memory rather than kill a process: here it stays balanced`,
      );
    return chosen;
  } finally {
    store.close();
  }
}

async function told(): Promise<ModeStatus> {
  const acts = await processActs("mode");
  const reading = openReading(meniskFile("queue.db"), processConnections, "none");
  try {
    return acts.run("mode", (act) => modeStatus(reading, act, readFacts(), clock.now().wall));
  } finally {
    reading.close();
  }
}
