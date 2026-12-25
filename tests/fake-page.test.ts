import { expect, test } from "bun:test";
import { fakeBrowser } from "./fake-page.ts";

// The browser in memory is anew before each test, what a test put in place of a part of it included.

const { elementOf, page } = fakeBrowser();
const ownParts = () => [
  Object.hasOwn(elementOf("how"), "querySelector"),
  page.document.startViewTransition,
];
const atFirst = ownParts();

test("a test may put its own parts in the browser", () => {
  elementOf("how").querySelector = () => null;
  page.document.startViewTransition = () => ({
    ready: Promise.resolve(),
    finished: Promise.resolve(),
  });
  expect(ownParts()).not.toEqual(atFirst);
});

test("the next one finds the browser's", () => {
  expect(ownParts()).toEqual(atFirst);
});
