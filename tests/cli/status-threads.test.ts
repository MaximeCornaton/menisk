import { describe, expect, spyOn, test } from "bun:test";
import { groupBySession, type SessionView } from "../../src/app/session-view.ts";
import { type ScreenData, summaryLine, threadsDoc } from "../../src/cli/status-threads.ts";
import * as width from "../../src/cli/terminal/width.ts";
import { CLUSTER_MAX } from "../../src/cli/terminal/wrap.ts";
import type { Refused } from "../../src/domain/queue.ts";
import { MINUTE, SECOND } from "../../src/domain/units.ts";
import { at, spanOf } from "../support.ts";
import { atTerminal, piped } from "../terminal.ts";
import { screen } from "./fixtures.ts";

const shown = (sessions: readonly SessionView[], columns = 120, shownSessions?: number) =>
  atTerminal(
    threadsDoc(
      { ...screen, sessions },
      [],
      shownSessions === undefined ? undefined : { sessions: shownSessions, jobs: Infinity },
    ),
    { columns, plain: true },
  );
const shop = at(screen.sessions, 0);
const mobile = at(screen.sessions, 1);
const blog = at(screen.sessions, 2);

describe("the threads of the live screen", () => {
  test("says a full mode under its head, and nothing of a mode in balanced", () => {
    const mode = { name: "full", since: 0, age: 3 * MINUTE } as const;
    const view = { ...screen.view, status: { ...screen.view.status, mode } };
    const text = piped(threadsDoc({ ...screen, view }));
    expect(text).toContain("full (chosen 3m00s ago): jobs may book 13.6GB");
    expect(piped(threadsDoc(screen))).not.toContain("jobs may book");
  });

  test("marks what a job holds at least, under its thread and in the bar", () => {
    const partial = {
      ...screen.view,
      status: {
        ...screen.view.status,
        running: screen.view.status.running.map((one) => ({ ...one, usedComplete: false })),
      },
      running: screen.view.running.map((one) => ({ ...one, usedComplete: false })),
    };
    const sessions = groupBySession(partial, new Map());
    const doc = threadsDoc({ view: partial, sessions });
    const text = atTerminal(doc, { columns: 120, plain: true });
    expect(text).toContain("4.5 GB+");
    expect(text).not.toMatch(/4\.5 GB(?!\+)/);
    // Only the key of the bar holds the sign here, and it is what gets it explained.
    expect(text).toContain("+ is at least that much");
  });

  test("groups neighbours of one class and outcome, with their count and total time", () => {
    expect(shown([shop])).toContain("✓ tests x2 41s");
  });

  describe("a job no rule describes", () => {
    const LONG = `cargo test ${"--a-long-option ".repeat(9)}end`;
    /** The screen of one session where these commands wait, and `running` stands for what runs. */
    const unruled = (waited: readonly string[], running?: string): ScreenData => {
      const { status } = screen.view;
      const ran =
        running === undefined
          ? status.running
          : status.running.map((one) => ({ ...one, class: "other", line: running }));
      const waiting = waited.map((line, index) => ({
        ...at(mobile.waiting, 0),
        pid: 50 + index,
        class: "other",
        line,
        place: index + 1,
      }));
      const view = { ...screen.view, status: { ...status, running: ran } };
      return { view, sessions: [{ ...mobile, waiting }] };
    };
    const at120 = (data: ScreenData) => atTerminal(threadsDoc(data), { columns: 120, plain: true });

    test("is told by its command, in its thread and in the key of the bar", () => {
      const text = at120(unruled(["pytest tests/unit", "pytest tests/unit", LONG], LONG));
      // Two that are the same line share theirs; another line has its own.
      expect(text).toContain("pytest tests/unit x2");
      expect(text).not.toContain("other");
      for (const line of text.split("\n")) expect(line.length).toBeLessThanOrEqual(120);
    });

    test("is cut in its middle in its thread, so that its end is read", () => {
      expect(at120(unruled([LONG]))).toMatch(/○ cargo test.*….*end/);
    });

    test("is cut in the key of the bar before the figures lose their room", () => {
      for (const columns of [120, 60]) {
        const text = atTerminal(threadsDoc(unruled([], LONG)), { columns, plain: true });
        expect(text).toContain("in use");
        expect(text).toMatch(/cargo.*….*end/);
      }
    });

    test("is cut before it is measured, which costs by its length", () => {
      const measured = spyOn(width, "cells");
      const long = "x".repeat(100_000);
      const columns = 120;
      try {
        for (const data of [unruled([long]), unruled([], long)])
          atTerminal(threadsDoc(data), { columns, plain: true });
        // What a cut reads of a name, and the facts said after it.
        const most = Math.max(...measured.mock.calls.map(([text]) => text.length));
        expect(most).toBeLessThanOrEqual((columns + 1) * CLUSTER_MAX + columns);
      } finally {
        measured.mockRestore();
      }
    });

    test("cannot send a control character to the screen by its command", () => {
      const hostile = `true ${String.fromCharCode(27)}]0;x${String.fromCharCode(7)}`;
      for (const data of [unruled([hostile]), unruled([], hostile)]) {
        const text = at120(data);
        expect(text).toContain("true");
        expect(text).not.toContain(String.fromCharCode(27));
        expect(text).not.toContain(String.fromCharCode(7));
      }
    });
  });

  test("a step with no awake time shows its calendar time, and none is missing", () => {
    const older: SessionView = {
      ...shop,
      recent: [
        { class: "lint", outcome: "passed", ran: spanOf(7_000, null), at: screen.view.now.wall },
      ],
    };
    expect(shown([older])).toContain("✓ lint 7s");
  });

  test("tells passed from failed by a sign, in the text, and by NO_COLOR without escapes", () => {
    const text = shown([shop]);
    expect(text).toContain("✓");
    expect(text).toContain("✗");
    expect(text).not.toContain(String.fromCharCode(27));
    const ascii = atTerminal(threadsDoc({ ...screen, sessions: [shop] }), {
      columns: 120,
      plain: true,
    });
    expect(ascii).toContain("bun test");
  });

  test("shows the newest done last, and at most three lines of each part", () => {
    const many: SessionView = {
      ...shop,
      recent: ["a", "b", "c", "d", "e"].map((klass, at) => ({
        class: klass,
        outcome: "passed" as const,
        ran: spanOf(1000),
        at: screen.view.now.wall - at * SECOND,
      })),
    };
    const lines = shown([many]).split("\n");
    const done = lines.filter((line) => /[✓✗]/.test(line));
    expect(done).toHaveLength(3);
    expect(done[2]).toContain("a");
  });

  test("says what waits with its place, and for the first that does not fit what it waits for", () => {
    const text = shown([mobile]);
    expect(text).toContain("type-check 1st, the queue lacks 2.9 GB for this job");
    expect(text).toContain("tests x2 3rd, 4th");
  });

  test("counts what does not fit under next, and invents no step", () => {
    const flood: SessionView = {
      ...mobile,
      waiting: ["a", "b", "c", "d", "e"].map((klass, index) => ({
        ...at(mobile.waiting, 0),
        pid: 50 + index,
        class: klass,
        place: index + 1,
      })),
    };
    const text = shown([flood]);
    expect(text).toContain("+2 more");
    expect(text).not.toMatch(/○ d/);
  });

  test("says a session waits for the person, with its time, only when the agent said so", () => {
    expect(shown([blog])).toContain("waits for you 4m 00s");
    expect(shown([{ ...blog, state: undefined }])).not.toContain("waits for you");
    expect(
      shown([{ ...blog, state: { is: "working", since: screen.view.now.wall } }]),
    ).not.toContain("waits for you");
  });

  test("below 100 columns the three parts are stacked, never cut", () => {
    const text = shown([shop], 76);
    expect(text).toContain("done  ✓ tests x2 41s");
    expect(text).toContain("now   ● type-check 26s");
    expect(text).toContain("next  ○ deploy 2nd");
  });

  test("says how many sessions are hidden", () => {
    expect(shown(screen.sessions, 120, 1)).toContain("2 more sessions hidden");
    expect(shown(screen.sessions, 120, 2)).toContain("1 more session hidden");
    expect(shown(screen.sessions, 120)).not.toContain("hidden");
  });

  test("a name from a conversation cannot send a control character to the screen", () => {
    const hostile = {
      ...shop,
      name: `bad${String.fromCharCode(27)}]0;owned${String.fromCharCode(7)}`,
    };
    const text = atTerminal(threadsDoc({ ...screen, sessions: [hostile] }), { columns: 120 });
    const colours = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g");
    const rest = text.replaceAll(colours, "").replaceAll("\n", "");
    expect([...rest].filter((one) => one.charCodeAt(0) < 32 || one.charCodeAt(0) === 127)).toEqual(
      [],
    );
  });

  test("a pipe gets one line for each thread, without a sign", () => {
    const text = piped(threadsDoc(screen));
    expect(text).toContain("10, done: ");
    expect(text).not.toContain("✓");
  });

  test("a grouped line says every place it covers, in the order they are served", () => {
    const job = at(mobile.waiting, 0);
    const waiting = [2, 5, 6, 7, 9].map((place, at) => ({ ...job, pid: 70 + at, place }));
    expect(shown([{ ...mobile, waiting }])).toContain("type-check x5 2nd, 5th to 7th, 9th");
  });

  test("a job that holds others stands alone on its line, with its reason, and the jobs behind it are grouped after it", () => {
    const job = at(mobile.waiting, 0);
    const waiting = [1, 2, 3, 4].map((place) => ({ ...job, pid: 70 + place, place }));
    const head: Refused = { kind: "refused", reason: { why: "memory", gb: 2 } };
    const view = { ...screen.view, reasons: new Map([[at(waiting, 1).pid, head]]) };
    const text = atTerminal(threadsDoc({ view, sessions: [{ ...mobile, waiting }] }), {
      columns: 120,
      plain: true,
    });
    expect(text).toContain("type-check 1st");
    expect(text).toContain("type-check 2nd, the queue lacks 2.0 GB for this job");
    expect(text).toContain("type-check x2 3rd, 4th");
  });

  test("a refused head that may still be passed says for how long", () => {
    const job = at(mobile.waiting, 0);
    const waiting = [{ ...job, place: 1 }];
    const head: Refused = {
      kind: "refused",
      reason: { why: "memory", gb: 2 },
      passable: 7 * MINUTE,
    };
    const view = { ...screen.view, reasons: new Map([[job.pid, head]]) };
    const text = atTerminal(threadsDoc({ view, sessions: [{ ...mobile, waiting }] }), {
      columns: 160,
      plain: true,
    });
    expect(text).toContain("for this job");
    expect(text).toContain("any job that fits may pass it for 7m 00s");
  });

  describe("the time to be passed, among the three lines of `next`", () => {
    /** One waiting job of each class, in order, of which one holds the others and may still be passed. */
    const nextWith = (classes: readonly string[], holding: number) => {
      const job = at(mobile.waiting, 0);
      const waiting = classes.map((name, index) => ({
        ...job,
        class: name,
        pid: 70 + index,
        place: index + 1,
      }));
      const head: Refused = {
        kind: "refused",
        reason: { why: "memory", gb: 2 },
        passable: 7 * MINUTE,
      };
      const view = { ...screen.view, reasons: new Map([[at(waiting, holding).pid, head]]) };
      return atTerminal(threadsDoc({ view, sessions: [{ ...mobile, waiting }] }), {
        columns: 160,
        plain: true,
      });
    };

    test("takes one of them", () => {
      const text = nextWith(["type-check", "lint", "build"], 0);
      expect(text).toContain("any job that fits may pass it for 7m 00s");
      expect(text).toContain("lint 2nd");
      expect(text).not.toContain("build 3rd");
      expect(text).toContain("+1 more");
    });

    test("is left out when one line is left: the reason it waits shows", () => {
      const text = nextWith(["type-check", "lint", "build", "tests"], 2);
      expect(text).toMatch(/build 3rd, .*for this job/);
      expect(text).not.toContain("may pass it");
      expect(text).toContain("+1 more");
    });
  });

  test("a job left behind says so, and is not grouped with one that runs", () => {
    const job = at(shop.running, 0);
    const text = shown([
      {
        ...shop,
        running: [
          { ...job, stranded: "left behind" as const },
          { ...job, pid: 90, stranded: null },
        ],
      },
    ]);
    expect(text).toContain("type-check 26s left behind, to be stopped");
    expect(text).toContain("type-check 26s");
    expect(text.match(/type-check x2/)).toBeNull();
  });

  test("a job that lives on after its place was freed says so, and so does one that cannot be read", () => {
    const job = at(shop.running, 0);
    const text = shown([
      {
        ...shop,
        running: [
          { ...job, counted: false, stranded: "abandoned" as const },
          { ...job, pid: 90, stranded: "cannot be read" as const },
        ],
      },
    ]);
    expect(text).toContain("type-check 26s abandoned, to be stopped, place freed");
    expect(text).toContain("type-check 26s cannot be read");
  });

  test("the headline never says nothing runs above a row that does", () => {
    const idle = { ...screen.view.status, running: [], waiting: [] };
    expect(summaryLine(idle)).toBe("Idle. Nothing runs and nothing waits.");
    expect(summaryLine(idle, 1)).toBe("Nothing holds a place; 1 still runs, its place freed.");
    expect(summaryLine(idle, 2)).toBe("Nothing holds a place; 2 still run, their places freed.");
    const busy = { ...idle, running: [at(shop.running, 0)] };
    expect(summaryLine(busy, 1)).toBe("1 running, 0 waiting; 1 still runs, its place freed.");
  });

  test("a job that is passed for as long as it may be says who may pass it still", () => {
    const job = at(mobile.waiting, 0);
    const refused: Refused = { kind: "refused", reason: { why: "memory", gb: 2 }, passable: 0 };
    const view = { ...screen.view, reasons: new Map([[job.pid, refused]]) };
    const text = atTerminal(threadsDoc({ view, sessions: [{ ...mobile, waiting: [job] }] }), {
      columns: 160,
      plain: true,
    });
    expect(text).toContain("only jobs that leave it its room pass it");
    expect(text).not.toContain("may pass it for");
  });

  test("the key lists what is reserved, the share serve counts, and what is in use, as a second fact", () => {
    const text = shown([shop]);
    expect(text).toContain("reserved   in use");
    expect(text).toMatch(/type-check\s+4\.0 GB\s+4\.5 GB/);
    // 13.6 GB that may be booked, less 4 + 2 + 6 + 0.5 reserved, whatever the jobs use.
    expect(text).toMatch(/free\s+1\.1 GB\n/);
    expect(text).not.toContain("~");
  });

  test("lists the running jobs up to the limit, then counts the rest", () => {
    const text = atTerminal(threadsDoc({ ...screen, sessions: [] }, [], { sessions: 0, jobs: 1 }), {
      columns: 100,
      plain: true,
    });
    expect(text).toContain("type-check");
    expect(text).not.toContain("tests ");
    expect(text).toContain("+3 more");
  });

  test("the fixture is a state the queue can be in", () => {
    const { status } = screen.view;
    expect(status.running.length).toBeLessThanOrEqual(status.capacity.jobs);
    const expected = status.running.reduce((sum, one) => sum + one.estimate, 0);
    expect(expected).toBeLessThanOrEqual(status.room);
    const places = screen.sessions.flatMap((one) => one.waiting.map((job) => job.place));
    expect(new Set(places).size).toBe(places.length);
    expect(places.length).toBe(status.waiting.length);
    expect(shown(screen.sessions)).toContain(`${status.waiting.length} waiting`);
  });
});
