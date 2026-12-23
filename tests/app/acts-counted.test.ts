import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openReading, QueueStore } from "../../src/adapters/queue-store.ts";
import { UsageStore } from "../../src/adapters/usage-store.ts";
import { performed } from "../../src/app/while-busy.ts";
import {
  ACT_WAITS,
  type ActName,
  type ActTable,
  type Attempt,
  type RecordedName,
} from "../../src/domain/acts.ts";
import { countedOf, type HistogramLine, isRecorded } from "../../src/domain/wait-record.ts";
import { holdLock } from "../adapters/holder.ts";
import { inAct, simulatedProcess, testActs } from "../support.ts";

// What every recorded act of the table counts, on every store, against a file that is held and one that is free.
setDefaultTimeout(60_000);

const isName = (name: string): name is ActName => Object.hasOwn(ACT_WAITS, name);
const isRecordedName = (name: ActName): name is RecordedName => isRecorded(ACT_WAITS[name]);
const NAMES = Object.keys(ACT_WAITS).filter(isName);
const RECORDED = NAMES.filter(isRecordedName);

/** The table of the program with every wait at a millisecond, so that a held file is given up at once. */
const TABLE: ActTable = { ...ACT_WAITS };
for (const name of NAMES) TABLE[name] = { ...ACT_WAITS[name], wait: 1 };

/** A store as an act sees it: one transaction that does nothing, on the file it opened. */
interface Store {
  run(attempt: Attempt): void;
  close(): void;
}

/** Every way the program has to take the lock of a file, each with the source that opens its connection. */
const STORES: { source: string; open(file: string): Store }[] = [
  {
    source: "queue-store.ts",
    open(file) {
      const store = new QueueStore(file, simulatedProcess());
      return {
        run: (attempt) => store.writeAct(attempt, () => undefined),
        close: () => store.close(),
      };
    },
  },
  {
    source: "queue-store.ts",
    open(file) {
      const reading = openReading(file, simulatedProcess(), "busy");
      return {
        run: (attempt) => reading.readAct(attempt, () => undefined),
        close: () => reading.close(),
      };
    },
  },
  {
    source: "usage-store.ts",
    open(file) {
      const store = new UsageStore(file, simulatedProcess());
      return { run: (attempt) => store.act(attempt, () => undefined), close: () => store.close() };
    },
  },
];

let folder: string;
let file: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "menisk-counted-"));
  file = join(folder, "queue.db");
  // A reading of no file is the empty queue in memory, which has no lock: the file is made first.
  const store = new QueueStore(file, simulatedProcess());
  inAct(store, () => {});
  store.close();
});
afterEach(() => rmSync(folder, { recursive: true }));

/** Every recorded act, run through its executor on a store of each kind: what each counted. */
async function counted(open: (file: string) => Store) {
  const lines: HistogramLine[] = [];
  const acts = testActs({ table: TABLE, record: { add: (added) => lines.push(...added) } });
  for (const name of RECORDED) {
    const store = open(file);
    await acts.run(name, (act) => performed(act, store.run)).catch(() => undefined);
    store.close();
  }
  acts.flush();
  return lines.map((line) => [line.act, countedOf(line) - line.gaveUp, line.gaveUp]).sort();
}

const each = (served: number, gaveUp: number) =>
  RECORDED.map((name) => [name, served, gaveUp]).sort();

describe.each(STORES.map((store, at) => [`${at} of ${store.source}`, store] as const))(
  "every recorded act on the store %s",
  (_, { open }) => {
    test("against a held file is a give-up", async () => {
      const holder = await holdLock(file);
      try {
        expect(await counted(open)).toEqual(each(0, 1));
      } finally {
        await holder.release();
      }
    });

    test("against a free file is served", async () => {
      expect(await counted(open)).toEqual(each(1, 0));
    });
  },
);

test("the stores above are every one that opens a file", () => {
  const sources = join(import.meta.dir, "..", "..", "src");
  const opening = readdirSync(sources, { recursive: true, encoding: "utf8" })
    .filter((name) => name.endsWith(".ts"))
    .filter((name) => /\bconnections\.open\(/.test(readFileSync(join(sources, name), "utf8")))
    .map((name) => name.split("/").at(-1))
    .sort();
  expect(opening).toEqual([...new Set(STORES.map(({ source }) => source))].sort());
});
