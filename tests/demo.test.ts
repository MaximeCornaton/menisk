import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEMO, demoFilm, LABEL } from "../site/build/demo.ts";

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

  test("is shown by the README with what it says as its text", () => {
    expect(read("README.md")).toContain(`<img src="${DEMO}" width="830" alt="${LABEL}">`);
  });
});
