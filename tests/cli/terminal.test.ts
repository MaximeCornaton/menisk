import { describe, expect, spyOn, test } from "bun:test";
import { SYSTEM_PATH } from "../../src/adapters/start-program.ts";
import { historyDoc } from "../../src/cli/history.ts";
import { statusDoc } from "../../src/cli/status.ts";
import { forAgent } from "../../src/cli/terminal/agent-line.ts";
import { b, type Doc, v } from "../../src/cli/terminal/blocks.ts";
import { COMMAND_MAX } from "../../src/cli/terminal/pipe.ts";
import { duration, money, size } from "../../src/cli/terminal/values.ts";
import { cells, head, tail } from "../../src/cli/terminal/width.ts";
import { CLUSTER_MAX } from "../../src/cli/terminal/wrap.ts";
import { summarize } from "../../src/domain/history.ts";
import { capacityOf } from "../../src/domain/machine.ts";
import { guideAt } from "../../src/domain/project.ts";
import { placed } from "../support.ts";
import { atTerminal, piped } from "../terminal.ts";
import { BUSY_STATUS, busy, DOCS, job, names } from "./fixtures.ts";
import { MAIN } from "./machine.ts";

const ESC = String.fromCharCode(27);
const BEL = String.fromCharCode(7);
const ANSI = new RegExp(`${ESC}\\[[0-9;]*m`, "g");
const lines = (text: string) => text.replace(ANSI, "").split("\n");

/** A status as the worst case writes it: long project, long session name, an emoji in the command. */
const long = (() => {
  const folder = `/Users/ana/DEV/${"a-very-long-project-name-".repeat(2).slice(0, 45)}`;
  const mine = (pid: number, session: number, priority = false) => ({
    ...job(pid, session, "bun run build 🚀 --watch --verbose --outDir dist/some/where", folder),
    priority,
  });
  const status = {
    ...busy,
    lanes: [
      { lane: "small" as const, running: [], waiting: [] },
      {
        lane: "large" as const,
        running: [{ ...mine(1, 1), startedAt: 0, ran: 5000, used: 3.2, usedComplete: true }],
        waiting: placed([mine(2, 2), mine(3, 3, true)]),
      },
    ],
  };
  return statusDoc(
    status,
    new Map([
      [1, "n".repeat(40)],
      [2, "日本語のセッション名前".repeat(3)],
    ]),
  );
})();

describe("a person line is never wider than the window, but that of a link", () => {
  /** A link alone on its line: cut, it would lead nowhere. */
  const LINK = /^ *\S*:\/\/\S*$/;
  const all = { ...DOCS, "worst case": long };
  for (const columns of [40, 76, 100, 120]) {
    test.each(Object.entries(all))(`%s, ${columns} columns`, (_, doc) => {
      for (const line of lines(atTerminal(doc, { columns }))) {
        if (!LINK.test(line)) expect(cells(line)).toBeLessThanOrEqual(columns);
      }
    });
  }

  test("a link is whole in a window it does not fit", () => {
    const link = guideAt("your-own-rules");
    const shown = atTerminal([b.note(["A rule of your own names them: ", link])], { columns: 40 });
    expect(lines(shown)).toContainEqual(expect.stringMatching(/^ *https:/));
    expect(shown).toContain(link);
  });

  test("what is reserved, its limit and what is used stay on one line at 80 columns", () => {
    const shown = atTerminal(BUSY_STATUS, { columns: 80, plain: true });
    expect(lines(shown)).toContain(
      "Large jobs  1 of 1 running, 2 waiting, 4.0 GB reserved of 10.0 GB, 3.7 GB used",
    );
  });

  test("a session stays when the line fits (100 columns)", () => {
    const shown = atTerminal(BUSY_STATUS, { columns: 100 });
    expect(shown).toContain("SESSION");
    expect(shown).toContain("payment refactor");
  });
});

describe("escape sequences from a conversation never reach the screen", () => {
  const hostile = `${ESC}]0;owned${BEL}tab\there\rcarriage\nline ${ESC}[31mred`;
  const doc: Doc = [
    b.summary([hostile]),
    b.note([v.command(hostile), v.session(1, hostile), v.folder(`/Users/ana/${hostile}`)]),
    b.table(
      [
        { head: "NAME", key: "name", of: "name" },
        { head: "COMMAND", key: "command", of: "command", flex: true },
      ],
      [[v.name(hostile), v.command(hostile)]],
    ),
  ];
  const allowed = (text: string) =>
    text.replace(ANSI, "").replaceAll("\n", "").replaceAll("\t", "");
  test("a person", () => {
    // biome-ignore lint/suspicious/noControlCharactersInRegex: this is the point of the test
    expect(allowed(atTerminal(doc, { columns: 100 }))).not.toMatch(/[\u0000-\u001f\u007f-\u009f]/);
  });
  test("a pipe", () => {
    // biome-ignore lint/suspicious/noControlCharactersInRegex: this is the point of the test
    expect(allowed(piped(doc))).not.toMatch(/[\u0000-\u001f\u007f-\u009f]/);
    expect(piped(doc).split("\n").at(-1)?.split("\t")).toHaveLength(2);
  });
  test("a line for an agent", () => {
    expect(forAgent([hostile])).not.toContain(ESC);
    expect(forAgent([hostile]).split("\n")).toHaveLength(1);
  });
});

describe("width counts what is seen", () => {
  test("emoji, flags, East Asian letters and marks", () => {
    expect(cells("abc")).toBe(3);
    expect(cells("🚀")).toBe(2);
    expect(cells("👨‍👩‍👧")).toBe(2);
    expect(cells("🇫🇷")).toBe(2);
    expect(cells("日本")).toBe(4);
    expect(cells("é")).toBe(1);
  });
  test("a cut never lands inside a grapheme", () => {
    expect(head("a👨‍👩‍👧b", 2)).toBe("a");
    expect(head("a👨‍👩‍👧b", 3)).toBe("a👨‍👩‍👧");
    expect(tail("a🇫🇷b", 2)).toBe("b");
    expect(head("日本語", 3)).toBe("日");
  });
});

describe("a pipe table", () => {
  test("is tab-separated, with the full folder", () => {
    const rows = piped(BUSY_STATUS)
      .split("\n")
      .filter((line) => line.includes("\t"));
    expect(rows.length).toBeGreaterThan(1);
    for (const row of rows) expect(row.split("\t")).toHaveLength(6);
    expect(rows.join("\n")).toContain("/Users/ana/DEV/shop");
  });

  test("cuts a long command in its middle, and only there", () => {
    const line = `bun test ${"first.test.ts ".repeat(40)}last.test.ts`;
    const table = b.table(
      [{ head: "Command", key: "command", of: "command" }],
      [[v.command(line)]],
    );
    const cell = piped([table]).split("\n")[1] ?? "";
    expect(cells(cell)).toBe(COMMAND_MAX);
    expect(cell).toStartWith("bun test first.test.ts");
    expect(cell).toContain("...");
    expect(cell).toEndWith("last.test.ts");
    expect(forAgent([v.command(line)])).toBe(line);
  });

  test("segments no more of a long command than a cut can show", () => {
    const line = "x".repeat(100 * COMMAND_MAX * CLUSTER_MAX);
    const table = b.table(
      [{ head: "Command", key: "command", of: "command" }],
      [[v.command(line)]],
    );
    const segmented = spyOn(Intl.Segmenter.prototype, "segment");
    piped([table]);
    const longest = Math.max(...segmented.mock.calls.map(([text]) => text.length));
    segmented.mockRestore();
    expect(longest).toBeLessThanOrEqual((COMMAND_MAX + 1) * CLUSTER_MAX);
  });
});

describe("a table", () => {
  const columns = [
    { head: "Job", key: "job", of: "text" },
    { head: "Used", key: "used", of: "text" },
  ] as const;

  test("has a value under each of its columns, in every row", () => {
    expect(() => b.table(columns, [[v.text("a"), v.text("b")]])).not.toThrow();
    expect(() => b.table(columns, [[v.text("a"), v.text("b")], [v.text("c")]])).toThrow(
      "row 1 of a table has 1 values for 2 columns",
    );
  });
});

describe("a table not built by b.table", () => {
  test("is not read by a person with its cells shifted: a short row is a fault", () => {
    const columns = [
      { head: "Job", key: "job", of: "text" },
      { head: "Used", key: "used", of: "text" },
    ] as const;
    const doc: Doc = [{ kind: "table", columns, rows: [[v.text("a")]] }];
    expect(() => atTerminal(doc)).toThrow("b.table guarantees the width");
  });
});

describe("a number that is not one", () => {
  test("never prints NaN, and money never goes below zero", () => {
    expect(duration(Number.NaN, "person")).toBe("-");
    expect(size(Number.NaN, "pipe")).toBe("-");
    expect(size(Number.POSITIVE_INFINITY, "pipe")).toBe("-");
    expect(money(-5, "person")).toBe("$0.00");
    expect(duration(-4000, "pipe")).toBe("0s");
  });
});

describe("a job whose memory is not known", () => {
  test("shows ? and says how many are unknown, never counting them as 0", () => {
    const unknown = {
      ...busy,
      lanes: busy.lanes.map((lane) => ({
        ...lane,
        running: lane.running.map((one) => ({ ...one, used: null, usedComplete: false })),
      })),
    };
    const shown = piped(statusDoc(unknown, names));
    expect(shown).toContain("reserved of 10.0GB, 0.0GB used, 1 unknown");
    expect(shown).toMatch(/running\t[^\t]*\t\?\t/);
  });
});

const WAITS = "~ is the memory a waiting job is expected to need.";
const LEAST = "+ is at least that much: the system does not tell of all of it.";
const UNTOLD = "? is what the system does not tell.";

test.each<[string, number | null, boolean, boolean, number, string[]]>([
  ["a job measured in full", 3.7, true, false, 200, []],
  ["a waiting job", 3.7, true, true, 200, [WAITS]],
  ["a minimum", 3.7, false, false, 200, [LEAST]],
  ["a memory not told", null, false, false, 200, [UNTOLD]],
  ["a memory column the window does not hold", null, false, true, 50, []],
])(
  "a person is told what the signs on the screen mean, of %s",
  (_, used, complete, waits, columns, told) => {
    const status = {
      ...busy,
      lanes: busy.lanes.map((lane) => ({
        ...lane,
        running: lane.running.map((one) => ({ ...one, used, usedComplete: complete })),
        waiting: waits ? lane.waiting : [],
      })),
    };
    // A narrow window wraps the legend: its words are read across the lines.
    const shown = atTerminal(statusDoc(status, names), { columns, plain: true }).replace(
      /\s+/g,
      " ",
    );
    expect([WAITS, LEAST, UNTOLD].filter((sign) => shown.includes(sign))).toEqual(told);
  },
);

test("a value that there is none of is not explained as one the system does not tell", () => {
  const doc = [b.facts([{ label: "Peak", text: [v.none()] }]), b.signs()];
  expect(atTerminal(doc, { plain: true })).not.toContain(UNTOLD);
});

test("a key that leaves out what is in use leaves out the meaning of its sign", () => {
  const doc = [
    b.bar(
      [
        {
          gb: 4,
          look: "job",
          key: {
            name: v.text("a-rule-name-that-crowds-the-key"),
            reserved: v.size(4),
            used: v.used({ gb: 3, complete: false }),
          },
        },
      ],
      0,
    ),
    b.signs(),
  ];
  const shown = (columns: number) => atTerminal(doc, { columns, plain: true });
  expect(shown(100)).toContain("+ is at least");
  expect(shown(40)).not.toContain("GB+");
  expect(shown(40)).not.toContain("+ is at least");
});

test("a run that had no measure reads no memory in the history, never 0", () => {
  const unmeasured = summarize([
    {
      class: "tests",
      lane: "large",
      outcome: "stopped",
      waited: { wall: 10, awake: 10 },
      ran: { wall: 100, awake: 100 },
      peak: null,
      estimate: 4,
    },
  ]);
  const shown = piped(historyDoc(unmeasured, 1));
  expect(shown).toContain("tests\t100%\t1\t-\t0s\t0s\t0s\t-\t-\t-\t-");
  expect(shown).not.toContain("GB");
  expect(shown).toContain("no run was measured");
  expect(shown).not.toContain("above the estimate (");
});

test("the history keeps the share of the memory held in a window of 80 columns", () => {
  const ran = { wall: 90_000, awake: 90_000 };
  const job = {
    lane: "large",
    outcome: "passed",
    waited: ran,
    ran,
    peak: 3,
  } as const;
  const day = summarize([
    { ...job, class: "type-check of the web app", estimate: 6 },
    { ...job, class: "tests of named files", estimate: 2 },
  ]);
  const shown = atTerminal(historyDoc(day, 7), { columns: 80, plain: true });
  expect(shown).toMatch(/CLASS +HELD +RUNS/);
  expect(shown).toMatch(/type-check of the web app +75% /);
  expect(shown).toMatch(/tests of named files +25% /);
});

test("a class that only a pass answered held nothing: a dash, not a share of nothing", () => {
  const time = { wall: 100, awake: 100 };
  const pass = { lane: "large", waited: time, ran: time, peak: null, estimate: 4 } as const;
  const day = summarize([{ ...pass, class: "check", outcome: "kept" }]);
  expect(piped(historyDoc(day, 1))).toMatch(/^check\t-\t0\t1\t/m);
});

test("the history points to rules of one's own when what no rule describes leads by far", () => {
  const ran = { wall: 90_000, awake: 90_000 };
  const job = { lane: "large", outcome: "passed", waited: ran, ran, peak: 3 } as const;
  const shown = (other: number) => {
    const jobs = [
      { ...job, class: "other", estimate: other },
      { ...job, class: "tests", estimate: 2 },
    ];
    return piped(historyDoc(summarize(jobs), 1));
  };
  expect(shown(6)).toContain("docs/usage.md#your-own-rules");
  expect(shown(3)).not.toContain("your-own-rules");
});

test("a lane says what is reserved beside what is used, so that a job can lack memory none uses yet", () => {
  const starting = {
    ...busy,
    lanes: busy.lanes.map((lane) => ({
      ...lane,
      running: lane.running.map((one) => ({ ...one, used: 0 })),
    })),
  };
  expect(piped(statusDoc(starting, names))).toContain("4.0GB reserved of 10.0GB, 0.0GB used");
});

test("an idle small lane says the count and the memory the machine gives it", () => {
  const idle = { ...busy, lanes: busy.lanes.map((l) => ({ ...l, running: [], waiting: [] })) };
  const lane = (memory: number) =>
    piped(statusDoc({ ...idle, capacity: capacityOf({ memory, cores: 4 }, "balanced") }, names));
  expect(lane(4)).toContain("Small jobs: up to 4 at once, 0.8GB together");
  expect(lane(16)).toContain("Small jobs: up to 4 at once, 3.0GB together");
});

test.each([
  ["warning", 10, 1],
  ["critical", 1, 1],
] as const)("with %s pressure, a lane says the jobs it takes now", (pressure, small, large) => {
  const capacity = capacityOf({ memory: 16, cores: 10 }, "balanced");
  const idle = { ...busy, lanes: busy.lanes.map((l) => ({ ...l, running: [], waiting: [] })) };
  const shown = piped(statusDoc({ ...idle, capacity, pressure }, names));
  expect(shown).toContain(`Small jobs: up to ${small} at once`);
  expect(shown).toContain(`Large jobs: up to ${large} at once`);
});

test("jobs that started before the machine ran short are counted beside what it takes now", () => {
  const twice = {
    ...busy,
    pressure: "warning" as const,
    lanes: busy.lanes.map((lane) => ({ ...lane, running: [...lane.running, ...lane.running] })),
  };
  const shown = piped(statusDoc(twice, names));
  expect(shown).toContain("Large jobs: 2 running, 1 at once now");
  expect(shown).not.toContain("2 of 1");
});

describe("--json is for the commands that have data", () => {
  const run = async (...args: string[]) => {
    const child = Bun.spawn([process.execPath, "--no-env-file", MAIN, ...args], {
      env: { PATH: SYSTEM_PATH, HOME: "/nonexistent-menisk-home" },
      stdout: "pipe",
      stderr: "pipe",
    });
    const [output, code] = [await new Response(child.stdout).text(), await child.exited];
    const errors = await new Response(child.stderr).text();
    return { output, errors, code };
  };
  test("--version, help and an unknown command print their text", async () => {
    expect((await run("--version", "--json")).output.trim()).not.toBe("null");
    const helped = await run("help", "--json");
    expect(helped.output).toContain("status");
    for (const asked of ["--help", "-h"]) expect(await run(asked)).toEqual(helped);
    const unknown = await run("nope", "--json");
    expect(unknown.code).toBe(2);
    expect(unknown.output).toBe("");
    expect(unknown.errors).toBe("menisk: unknown command nope: menisk --help lists the commands\n");
  });
});

test("what a job holds at least is marked, in its row and in the total of its lane", () => {
  const partial = {
    ...busy,
    lanes: busy.lanes.map((lane) => ({
      ...lane,
      running: lane.running.map((one) => ({ ...one, usedComplete: false })),
    })),
  };
  const shown = piped(statusDoc(partial, names));
  expect(shown).toContain("4.0GB reserved of 10.0GB, 3.7GB+ used");
  expect(shown).toMatch(/running\t[^\t]*\t3\.7GB\+\t/);
});
