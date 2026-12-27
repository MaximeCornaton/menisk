import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEMO, demoFilm, LABEL } from "../site/build/demo.ts";
import { recordedScreen } from "../site/build/demo-screen.ts";
import { simulate, USUAL, type Work } from "../site/simulation.ts";

// The film at the top of the README is committed: it is what would be made now, and it tells its story.

const ROOT = join(import.meta.dir, "..");
const read = (file: string) => readFileSync(join(ROOT, file), "utf8");
const film = read(DEMO);
/** What a reader who asks for less movement sees: all but what the last frame has not. */
const still = film.replace(/<g class="moves f\d+ off">[\s\S]*?<\/g>/g, "");

describe("the film of the README", () => {
  test("is the one `bun run site:demo` would write now", async () => {
    expect(await demoFilm()).toBe(film);
  });

  test("is small, lasts about twenty seconds and loads nothing", () => {
    expect(Buffer.byteLength(film)).toBeLessThan(150_000);
    const length = Number(/--length:(\d+)ms/.exec(film)?.[1]);
    expect(length).toBeGreaterThan(15_000);
    expect(length).toBeLessThan(20_000);
    expect(film).not.toMatch(/<script|<foreignObject|<image|href=|url\(|@import/);
  });

  test("ends, still, on jobs that run, one that waits for memory and one that is done", () => {
    for (const shown of [">●<", ">○<", ">✓<", ">lacks<", ">running,<"])
      expect(still).toContain(shown);
  });

  test("ends on the way out that the live screen shows", () => {
    for (const word of [">q<", ">leave<"]) expect(still).toContain(word);
  });

  test("is shown by the README with what it says as its text", () => {
    expect(read("README.md")).toContain(`<img src="${DEMO}" width="830" alt="${LABEL}">`);
  });
});

/** Reads the screen once the agents of `work` have lived `seconds`. */
function screenAfter(work: Work[], seconds: number) {
  const screen = recordedScreen(USUAL, work);
  for (let second = 0; second < seconds; second++) screen.advance();
  return screen.read().data.view;
}

describe("the screen of the simulation", () => {
  test("gives the running jobs as the store does, by id, not by agent", () => {
    // The first agent asks after the second: its job has the higher id.
    const view = screenAfter(
      [
        ["late", ["tsc"], 3],
        ["early", ["eslint"], 1],
      ],
      4,
    );
    const inOrder = ["lint", "type-check"];
    expect(view.status.lanes.flatMap(({ running }) => running.map((job) => job.class))).toEqual(
      inOrder,
    );
    expect(view.running.map((job) => job.class)).toEqual(inOrder);
  });
});

describe("an agent that arrives", () => {
  test.each([0, 1, 2, 12])("asks once %i seconds have passed", (arrives) => {
    const { agents, advance } = simulate(USUAL, [["one", ["tsc"], arrives]]);
    const [agent] = agents;
    if (!agent) throw new Error("no agent");
    for (let second = 0; second < arrives; second++) {
      expect(agent.state).toBe("thinking");
      expect(agent.since).toBe(second);
      advance(1);
    }
    // With no arrival it waits from the start; else it has just asked, and may have started at once.
    expect(agent.state).toBe(arrives === 0 ? "waiting" : "running");
    expect(agent.since).toBe(0);
  });
});
