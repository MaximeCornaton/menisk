import { describe, expect, test } from "bun:test";
import type { SessionView } from "../../src/app/session-view.ts";
import { threadsDoc } from "../../src/cli/status-threads.ts";
import { atTerminal, piped } from "../terminal.ts";
import { screen } from "./fixtures.ts";

const shown = (sessions: readonly SessionView[], columns = 120, shownSessions?: number) =>
  atTerminal(threadsDoc({ ...screen, sessions }, [], shownSessions), { columns, plain: true });
const [shop, mobile, blog] = screen.sessions as [SessionView, SessionView, SessionView];

describe("the threads of the live screen", () => {
  test("groups neighbours of one class and outcome, with their count and total time", () => {
    expect(shown([shop])).toContain("✓ tests x2 41s");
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
        ran: 1000,
        at: screen.now - at * 1000,
      })),
    };
    const lines = shown([many]).split("\n");
    const done = lines.filter((line) => /[✓✗]/.test(line));
    expect(done).toHaveLength(3);
    expect(done[2]).toContain("a");
  });

  test("says what waits with its place, and for the first that does not fit what it waits for", () => {
    const text = shown([mobile]);
    expect(text).toContain("type-check 1st, when 2.5 GB more are free");
    expect(text).toContain("tests x2 2nd");
  });

  test("counts what does not fit under next, and invents no step", () => {
    const flood: SessionView = {
      ...mobile,
      waiting: ["a", "b", "c", "d", "e"].map((klass, at) => ({
        ...(mobile.waiting[0] as SessionView["waiting"][number]),
        pid: 50 + at,
        class: klass,
        place: at + 1,
      })),
    };
    const text = shown([flood]);
    expect(text).toContain("+2 more");
    expect(text).not.toContain("d ");
  });

  test("says a session waits for the person, with its time, only when the agent said so", () => {
    expect(shown([blog])).toContain("waits for you 4m 00s");
    expect(shown([{ ...blog, state: undefined }])).not.toContain("waits for you");
    expect(shown([{ ...blog, state: { is: "working", since: screen.now } }])).not.toContain(
      "waits for you",
    );
  });

  test("below 100 columns the three parts are stacked, never cut", () => {
    const text = shown([shop], 76);
    expect(text).toContain("done  ✓ tests x2 41s");
    expect(text).toContain("now   ● type-check 26s");
    expect(text).toContain("next  ○ build 3rd");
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
});
