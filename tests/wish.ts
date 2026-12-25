import { afterAll } from "bun:test";

/** The reader's wish for less movement, as the browser tells it: it can change while the page is open. It counts the
    reads of `matches` made outside the report of a change, the reads that can take a change from Chrome. */
class Wish extends EventTarget implements MediaQueryList {
  #matches = false;
  #reporting = false;
  readsBetweenChanges = 0;
  readonly media = "(prefers-reduced-motion: reduce)";
  onchange = null;
  get matches(): boolean {
    if (!this.#reporting) this.readsBetweenChanges++;
    return this.#matches;
  }
  addListener(): void {}
  removeListener(): void {}
  turn(on: boolean): void {
    this.#matches = on;
    this.#reporting = true;
    this.dispatchEvent(new Event("change"));
    this.#reporting = false;
  }
}
/** The one wish of a run of the tests: the site follows the first list it asks, for as long as the run lasts. */
export const wish = new Wish();

/** The browser of the file that calls it tells that wish. */
export function installWish(): void {
  const before = globalThis.matchMedia;
  Object.assign(globalThis, { matchMedia: () => wish });
  afterAll(() => Object.assign(globalThis, { matchMedia: before }));
}
