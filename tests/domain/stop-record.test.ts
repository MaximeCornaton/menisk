import { expect, test } from "bun:test";
import { Roster } from "../../src/domain/processes.ts";
import { StopLog, type StopState } from "../../src/domain/stop-record.ts";

const asked = { wall: 1, awake: 1 };
const forced = { wall: 2, awake: 2 };
/** A look that finds these processes alive and no other: the roster then holds them. */
function holding(roster: Roster, ...pids: number[]) {
  roster.look(
    () => [],
    pids,
    (pid) => (pids.includes(pid) ? `boot:${pid}` : undefined),
  );
  return pids.map((pid) => ({ pid, born: `boot:${pid}` }));
}

test("only news reaches the record of a stop: the ask, a process not yet written, the first force", () => {
  const written: StopState[] = [];
  const roster = new Roster();
  const log = new StopLog({ keep: (stop) => written.push(stop) > 0 }, roster);
  const one = holding(roster, 1);
  log.keep({ asked, forced: null });
  log.keep({ asked, forced: null });
  const two = holding(roster, 1, 2);
  log.keep({ asked, forced: null });
  // One that ended is no news.
  holding(roster, 2);
  log.keep({ asked, forced: null });
  log.keep({ asked, forced });
  log.keep({ asked, forced });
  expect(written).toEqual([
    { asked, forced: null, found: one },
    { asked, forced: null, found: two },
    { asked, forced, found: [{ pid: 2, born: "boot:2" }] },
  ]);
});

test("what the record did not take is told again at the next look", () => {
  let isBusy = true;
  const written: StopState[] = [];
  const log = new StopLog({ keep: (stop) => !isBusy && written.push(stop) > 0 }, new Roster());
  log.keep({ asked, forced: null });
  isBusy = false;
  log.keep({ asked, forced: null });
  log.keep({ asked, forced: null });
  expect(written).toEqual([{ asked, forced: null, found: [] }]);
});
