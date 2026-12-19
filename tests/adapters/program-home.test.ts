import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { programHome } from "../../src/adapters/program-home.ts";
import { posixDialect, windowsDialect } from "../../src/domain/dialect.ts";

// The order of Git Bash for $HOME: HOME, else HOMEDRIVE and HOMEPATH when that folder exists, else the profile.
let root: string;
let network: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "menisk-home-"));
  network = join(root, "network");
  mkdirSync(network);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const PROFILE = "profile";
/** The environment that names `folder` as a network home: a drive and a path that make it when put together. */
const networkHome = (folder: string) => ({
  HOMEDRIVE: dirname(folder),
  HOMEPATH: `/${basename(folder)}`,
});

test("HOME, when it is set, even when a network home exists", () => {
  expect(programHome({ HOME: "githome", ...networkHome(network) }, PROFILE, windowsDialect)).toBe(
    "githome",
  );
});

test("the network home, when HOME is not set and the folder exists", () => {
  expect(programHome(networkHome(network), PROFILE, windowsDialect)).toBe(
    `${dirname(network)}/${basename(network)}`,
  );
});

test.each([
  ["a folder that does not exist", () => networkHome(join(root, "nowhere"))],
  ["a drive without a path", () => ({ HOMEDRIVE: root })],
  ["a path without a drive", () => ({ HOMEPATH: "/network" })],
  ["nothing", () => ({})],
])("the profile, when HOME is not set and the network home is %s", (_, env) => {
  expect(programHome(env(), PROFILE, windowsDialect)).toBe(PROFILE);
});

test("the home that is asked for, off Windows, whatever the environment says", () => {
  expect(programHome({ HOME: "githome", ...networkHome(network) }, PROFILE, posixDialect)).toBe(
    PROFILE,
  );
});
