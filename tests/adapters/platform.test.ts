import { expect, test } from "bun:test";
import { chooseSystem } from "../../src/adapters/platform.ts";

const CHOICES = { linux: async () => "linux", macos: async () => "macos" };

test.each([
  ["linux", "linux"],
  ["darwin", "macos"],
])("%s is given its own", async (platform, chosen) => {
  expect(await chooseSystem(CHOICES, platform)).toBe(chosen);
});

test.each(["win32", "freebsd", "constructor"])("%s is given none", async (platform) => {
  await expect(chooseSystem(CHOICES, platform)).rejects.toThrow(`not on ${platform}`);
});
